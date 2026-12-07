import {readFile} from 'node:fs/promises';import {db} from '../lib/db.js';
try{await db().query(await readFile(new URL('../lib/schema.sql',import.meta.url),'utf8'));console.log('Online database initialized.');}finally{await db().end();}
