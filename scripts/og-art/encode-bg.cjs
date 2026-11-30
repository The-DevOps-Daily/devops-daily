// usage: node scripts/og-art/encode-bg.cjs in.png out.jpg
// mozjpeg at the highest quality (82 down to 70) that fits 45 KB, like the other backgrounds.
const fs = require('fs');
const sharp = require('sharp');

(async () => {
  const [source, output] = process.argv.slice(2);
  if (!source || !output) throw new Error('usage: encode-bg.cjs in.png out.jpg');
  let buffer;
  let quality;
  for (quality = 82; quality >= 70; quality -= 2) {
    buffer = await sharp(source).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (buffer.length <= 45 * 1024) break;
  }
  fs.writeFileSync(output, buffer);
  console.log(`${output}: q${Math.max(quality, 70)} ${(buffer.length / 1024).toFixed(1)} KB`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
