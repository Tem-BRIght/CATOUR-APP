const fs = require('fs');
const icons = require('ionicons/icons');
const names = Object.keys(icons).sort();
const content = `declare module 'ionicons/icons' {\n` + 
  names.map(n => `  export const ${n}: string;`).join('\n') + 
  `\n}\n`;
fs.writeFileSync('src/types/ionicons.d.ts', content, 'utf8');
console.log('Regenerated', names.length, 'Ionicons exports');
