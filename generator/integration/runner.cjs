const fs=require('node:fs');
const {verify}=require('./generator/integration/replay.js');
const rows=JSON.parse(fs.readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(rows.map(r=>verify(r.puzzle,r.witness))));
