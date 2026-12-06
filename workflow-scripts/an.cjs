const fs=require("fs");
const rows=fs.readFileSync(process.argv[2],"utf8").trim().split("\n").map(JSON.parse);
const firstSession=rows.find(r=>r.role!=="intake")?.sessionId;
for(const r of rows){
  if(r.role==="intake") continue;
  const rep=r.reply||{};
  const tc=(rep.toolCalls||[]).map(t=>t.name+" "+JSON.stringify(t.input).slice(0,240));
  if(r.role==="critic"){
    const sub=(rep.toolCalls||[]).find(t=>t.name==="submit_review");
    const subj=/^Subject: (.*)$/m.exec(typeof r.messages[0].content==="string"?r.messages[0].content:JSON.stringify(r.messages[0].content))?.[1];
    if(sub) console.log(r.time.slice(11,23),"CRITIC",r.sessionId.slice(-6),subj,"=>",sub.input.verdict,"|",sub.input.summary?.slice(0,200));
    else if(tc.length) console.log(r.time.slice(11,23),"critic-call",subj,tc.join(" ; ").slice(0,300));
  } else if(r.role==="specialist"){
    const w=(rep.toolCalls||[]).filter(t=>t.name==="write_file").map(t=>t.input.path);
    if(w.length) console.log(r.time.slice(11,23),"SPEC",r.label,"run",r.runId.slice(-6),"writes",w.join(","));
  }
}
