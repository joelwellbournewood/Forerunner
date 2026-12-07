const {DatabaseSync}=require("node:sqlite");
const db=new DatabaseSync(process.argv[2],{readOnly:true});
const sql=process.argv[3];
console.log(JSON.stringify(db.prepare(sql).all(),null,0));
