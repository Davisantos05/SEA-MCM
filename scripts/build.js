const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist');
const publicFiles = [
  'index.html', 'styles.css', 'config.js', 'logic.js', 'data.js', 'cloud.js', 'app.js',
  'assets/escudo-sea-mcm.jpeg'
];
fs.mkdirSync(path.join(output, 'assets'), { recursive: true });
for (const file of publicFiles) {
  fs.copyFileSync(path.join(root, file), path.join(output, file));
}
console.log('Build estático disponível em dist/.');
