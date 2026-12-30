import * as O from './organic.mjs';const t=Date.now();O.setDetail(+process.argv[2]);const m=O.buildOrganic(+process.argv[3]);console.log(m.idx.length/3,(Date.now()-t)/1000);
