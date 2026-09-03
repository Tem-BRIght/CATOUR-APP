import fs from 'fs';
import * as icons from 'ionicons/icons/index.js';

const names = Object.keys(icons).sort().filter(n => n !== 'default');
const content = `declare module 'ionicons/icons' {\n` + 
  names.map(n => `  export const ${n}: string;`).join('\n') + 
  `\n}\n`;

fs.writeFileSync('src/types/ionicons.d.ts', content, 'utf8');
console.log('Regenerated', names.length, 'Ionicons exports');
