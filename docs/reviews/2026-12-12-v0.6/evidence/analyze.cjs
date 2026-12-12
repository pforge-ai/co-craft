// For the solid-colour, single-tone samples in this directory only.
// Run with ffmpeg and ffprobe on PATH. Frame numbers start at zero.
const { execFileSync } = require('node:child_process');
const exec = (bin, args) => execFileSync(bin, args, { maxBuffer: 16e6 });

for (const file of process.argv.slice(2)) {
  console.log(file);
  const data = JSON.parse(exec('ffprobe', [
    '-v', 'error', '-show_entries', 'stream=codec_name,width,height,duration,nb_frames,r_frame_rate', '-of', 'json', file,
  ]));
  console.log(data.streams);
  const rgb = exec('ffmpeg', [
    '-loglevel', 'error', '-i', file, '-vf', 'scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo', '-',
  ]);
  const changes = [];
  let previous = '';
  for (let i = 0; i < rgb.length / 3; i++) {
    const colors = [...rgb.subarray(i * 3, i * 3 + 3)];
    const max = Math.max(...colors);
    const color = max < 40 ? 'K' : 'RGB'[colors.indexOf(max)];
    if (color !== previous) changes.push([i, color, ...colors]);
    previous = color;
  }
  console.log('video', JSON.stringify(changes.slice(0, 25)));
  if (!data.streams.some((stream) => stream.codec_name === 'aac')) continue;
  const pcm = exec('ffmpeg', ['-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '48000', '-f', 'f32le', '-']);
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  // Estimate each stable tone by counting rising zero crossings in the middle 200 ms of each 250 ms window.
  const freq = [];
  for (let start = 0; start + 12000 <= samples.length; start += 12000) {
    let crossings = 0;
    let energy = 0;
    for (let i = start + 1200; i < start + 10800; i++) {
      if (samples[i] <= 0 && samples[i + 1] > 0) crossings++;
      energy += samples[i] ** 2;
    }
    freq.push(energy / 9600 < 1e-6 ? '--' : crossings * 5);
  }
  console.log('audio 0.25s', freq.join(' '));
}
