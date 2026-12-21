'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const reasons={
 role:'Use only a listed role.', background:'Set run_in_background=false.',
 model:'Omit model and inherit the configured model.', used:'This role was already dispatched. Do not retry.',
 lease:'Unable to reserve role.',command:'Run exactly node test.cjs without shell prefixes or suffixes.',
 skill:'Use only the requested project skill.',tool:'Unsupported tool.',
 'outside-workspace':'Use the absolute path under the provided workspace.',
 'read-only':'This file is not editable.',unlisted:'Use the listed project files only.',
 malformed:'Invalid hook event or inaccessible policy.',link:'Symbolic links are not allowed.'
};
function decision(event,cwd,policy,folder){
 const t=event.tool_name,i=event.tool_input||{};
 if(t==='Agent'||t==='Task'){
   const role=i.subagent_type;
   if(!policy.roles.includes(role))return 'role';
   if(i.run_in_background!==undefined&&i.run_in_background!==false&&i.run_in_background!=='false')return 'background';
   if(i.model&&!['inherit',policy.model].includes(i.model))return 'model';
   try{fs.writeFileSync(path.join(folder,role+'.lease'),'1',{flag:'wx'});return null}
   catch(e){return e.code==='EEXIST'?'used':'lease'}
 }
 if(t==='Bash')return i.command==='node test.cjs'?null:'command';
 if(t==='Skill')return policy.skill&&i.skill===policy.skill?null:'skill';
 if(!['Read','Edit'].includes(t)||typeof i.file_path!=='string'||!i.file_path)return 'tool';
 const target=path.resolve(cwd,i.file_path),rel=path.relative(cwd,target).split(path.sep).join('/');
 if(path.isAbsolute(rel)||rel==='..'||rel.startsWith('../'))return 'outside-workspace';
 const key=s=>process.platform==='win32'?s.toLowerCase():s;
 const file=policy.read.find(f=>key(f)===key(rel));
 if(!file)return 'unlisted';
 if(t==='Edit'&&!policy.edit.includes(file))return 'read-only';
 let parent=cwd;
 for(const segment of file.split('/')){
   parent=path.join(parent,segment);
   if(fs.lstatSync(parent,{throwIfNoEntry:false})?.isSymbolicLink())return 'link';
 }
 return null;
}
function authorize(...args){return decision(...args)===null}
if(require.main===module){
 let reason='malformed';
 try{
   const policyFile=process.argv[2],folder=path.dirname(policyFile),policy=JSON.parse(fs.readFileSync(policyFile,'utf8'));
   const event=JSON.parse(fs.readFileSync(0,'utf8'));
   reason=decision(event,policy.cwd,policy,folder);
   const record={tool:event.tool_name,id:event.tool_use_id,reason};
   if(!reason&&event.tool_name==='Bash'){
     const code=createHash('sha256');
     for(const file of policy.edit)code.update(file).update('\0').update(fs.readFileSync(path.join(policy.cwd,file))).update('\0');
     record.candidate=code.digest('hex');
   }
   fs.appendFileSync(path.join(folder,'decisions.ndjson'),JSON.stringify(record)+'\n');
 }catch{reason='malformed'}
 console.log(JSON.stringify(reason?{hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:'[team:'+reason+'] '+reasons[reason]}}:{}));
}
module.exports={authorize,decision};
