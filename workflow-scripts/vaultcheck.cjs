const fs=require("fs"),path=require("path"),c=require("crypto");
const envVals=[["FORERUNNER_TEST_GITHUB_TOKEN",process.env.FORERUNNER_TEST_GITHUB_TOKEN],["GH_TOKEN",process.env.GH_TOKEN],["GITHUB_TOKEN",process.env.GITHUB_TOKEN],["FORERUNNER_ANTHROPIC_API_KEY",process.env.FORERUNNER_ANTHROPIC_API_KEY]].filter(([,v])=>v&&v.length>8);
const out={vaults:0,decrypted:0,entries:0,matchEnv:0,realFormat:0,failed:0,envChecked:envVals.map(([n])=>n)};
for(const f of fs.readFileSync(process.argv[2],"utf8").trim().split("\n")){
  out.vaults++;
  try{
    const d=JSON.parse(fs.readFileSync(f,"utf8"));const stem=path.basename(f,".json");const key=fs.readFileSync(path.join(path.dirname(f),stem+".key"));
    const k=c.scryptSync(key,Buffer.from(d.kdf.salt,"base64"),32,{N:d.kdf.N,r:d.kdf.r,p:d.kdf.p,maxmem:256*1024*1024});
    out.decrypted++;
    for(const [acct,box] of Object.entries(d.entries)){
      if(acct!=="github_token")continue;out.entries++;
      const dc=c.createDecipheriv("aes-256-gcm",k,Buffer.from(box.iv,"base64"));dc.setAAD(Buffer.from("forerunner-vault:v1:"+acct));dc.setAuthTag(Buffer.from(box.tag,"base64"));
      const v=Buffer.concat([dc.update(Buffer.from(box.ct,"base64")),dc.final()]).toString("utf8");
      if(envVals.some(([,e])=>e===v))out.matchEnv++;
      if(/^(ghp_|gho_|ghs_|ghu_|github_pat_)[A-Za-z0-9_]{20,}$/.test(v))out.realFormat++;
    }
  }catch(e){out.failed++}
}
console.log(JSON.stringify(out));
// second pass: are the tokens one value, and does that value appear in the repo's bench/stand-in sources?
{
  const vals=new Set();
  for(const f of fs.readFileSync(process.argv[2],"utf8").trim().split("\n")){
    const d=JSON.parse(fs.readFileSync(f,"utf8"));if(!d.entries.github_token)continue;const stem=path.basename(f,".json");const key=fs.readFileSync(path.join(path.dirname(f),stem+".key"));
    const k=c.scryptSync(key,Buffer.from(d.kdf.salt,"base64"),32,{N:d.kdf.N,r:d.kdf.r,p:d.kdf.p,maxmem:256*1024*1024});
    const box=d.entries.github_token;const dc=c.createDecipheriv("aes-256-gcm",k,Buffer.from(box.iv,"base64"));dc.setAAD(Buffer.from("forerunner-vault:v1:github_token"));dc.setAuthTag(Buffer.from(box.tag,"base64"));
    vals.add(Buffer.concat([dc.update(Buffer.from(box.ct,"base64")),dc.final()]).toString("utf8"));
  }
  const {execFileSync}=require("child_process");let inRepo=0;
  for(const v of vals){try{execFileSync("git",["-C","/home/user/Forerunner","grep","-q","-F",v,"--","scripts","tests","packages","apps"]);inRepo++}catch{}}
  console.log(JSON.stringify({distinct:vals.size,distinctFoundLiterallyInRepoSources:inRepo}));
}
