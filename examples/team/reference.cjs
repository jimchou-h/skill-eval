const tasks = require('./tasks.json');
module.exports = [
  { 'solution.cjs': tasks[0].files['solution.cjs'].replace('关闭', '关闭工单') },
  {
    'solution.cjs':
      "module.exports=rows=>rows.reduce((a,x,i)=>{const email=x.email?.trim();if(email)a.saved.push({name:x.name,email});else a.errors.push({line:i+2,reason:'缺邮箱'});return a},{saved:[],errors:[]})",
  },
  {
    'solution.cjs':
      "const format=x=>(x.id??'-')+':'+(x.status==='paid'?'已付':'待付');module.exports={format,render:rows=>rows.map(format).join('|')}",
  },
  {
    'solution.cjs':
      "module.exports=async r=>{await r.lock();const {store,key,payload,owner}=r,old=store.get(key);if(old)return old.owner!==owner?'DENIED':old.payload!==payload?'CONFLICT':old.id;if(r.now()>=r.deadline)return 'EXPIRED';const id=r.issue();store.set(key,{id,owner,payload});return id}",
  },
  {
    'policy.cjs': "exports.canView=(u,o)=>typeof u?.id==='string'&&!!u.id&&u.id===o?.owner",
    'export.cjs':
      "module.exports=(u,o)=>require('./policy.cjs').canView(u,o)?{id:o.id,total:o.total}:null",
    'view.cjs':
      "module.exports=(u,o)=>require('./policy.cjs').canView(u,o)?'#'+o.id+' 共'+o.total:null",
  },
];
