// State + business rules. Everything lives in localStorage so the full workflow is testable offline.
// Auth adapter: replace E.login / E.register / E.staffLogin with Netlify Identity or a JWT API; the rest of the app only reads E.user() / E.staff().
(function(){
const KEY='emv_state_v2';
// Local testing (localhost or a file opened from disk) gets demo accounts and demo PINs. On the live domain they are switched off automatically.
const DEV=/^(localhost|127\.0\.0\.1|\[::1\]|)$/.test(location.hostname);
const CFG=window.EMV_CONFIG={
  paystackKey:'pk_test_xxxxxxxx',            // put your Paystack PUBLIC key here (demo mode runs while it contains "xxxx")
  whatsapp:'2349056094332',                   // 09056094332 in international format, no +
  phone:'09056094332',
  bank:{name:'Emevine Perfumes Ltd',bank:'Your Bank Plc',acct:'0123456789'},
  freeShipAbove:100000,
  zones:{'Lagos Mainland':2500,'Lagos Island':3500,'Abuja / Port Harcourt':5500,'Other States':7000},
  // DISCOUNT POLICY: standard discounts are 5% (6+ of an item) and 15% (24+ of an item). 15% is the hard ceiling.
  // Anything higher is only possible through an authorized promo or referral code created by the Super Admin.
  tiers:[{min:24,off:.15},{min:6,off:.05}],bizMinOff:.05,maxStdOff:.15,
  tierBasis:'item',                           // 'item' = quantity of each product decides the discount; 'order' = total units in the order decide it
  distributorSubaccount:'ACCT_xxxxxxxx',      // Paystack subaccount_code for regional distributor settlements
  demoAccess:DEV                              // demo sign-in buttons and demo PINs: only on localhost, never on the live site
};
const STAGES=['Pending Payment','Confirmed','Packaged','Out for Delivery','Delivered'];
// Staff sign-in groups. Role keys are unchanged so saved data keeps working.
// Super Admin = admin | Staff = sales (POS) and dispatch | Procurement = inventory and production
const GROUPS={admin:'Super Admin',staff:'Staff',procurement:'Procurement'};
const ROLE_GROUP={admin:'admin',sales:'staff',dispatch:'staff',inventory:'procurement'};
const seed=()=>({v:1,seq:1000,
  users:!DEV?[]:[
   {id:'U1',type:'individual',name:'Ada Okafor',email:'ada@demo.ng',phone:'08030000001',pass:'demo',addresses:['12 Admiralty Way, Lekki'],wishlist:['P12'],points:240},
   {id:'U2',type:'business',name:'Tunde Bello',biz:'Bello Beauty Hub',bizType:'Boutique',addr:'5 Allen Avenue, Ikeja',state:'Lagos',email:'biz@demo.ng',phone:'08030000002',pass:'demo',addresses:['5 Allen Avenue, Ikeja'],wishlist:[],points:0,manager:'Emevine sales, WhatsApp 0905 609 4332'}],
  staff:!DEV?[]:[
   {id:'S0',name:'Emeka (Owner)',role:'admin',pin:'1111',active:true,code:'',sub:''},
   {id:'S1',name:'Funke',role:'sales',pin:'2222',active:true,code:'FUNKE5',sub:'ACCT_funke_demo'},
   {id:'S2',name:'Ibrahim (Procurement)',role:'inventory',pin:'3333',active:true,code:'',sub:''},
   {id:'S3',name:'Segun',role:'dispatch',pin:'4444',active:true,code:'',sub:''}],
  products:JSON.parse(JSON.stringify(window.EMV_CATALOG)),
  promos:[{code:'WELCOME10',pct:10,by:'Emevine'}].concat(DEV?[{code:'FUNKE5',pct:5,staff:'S1',by:'Emeka (Owner)'}]:[]),
  orders:[],audit:[],batches:[],cart:[],promo:'',zone:'Lagos Mainland',session:null});
let S;try{S=JSON.parse(localStorage.getItem(KEY));if(!S||S.v!==1)S=seed()}catch(e){S=seed()}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(S));return true}catch(e){return false}};
const E=window.EMV={cfg:CFG,STAGES,GROUPS,ROLE_GROUP,save,
  get s(){return S},
  fmt:n=>'₦'+Math.round(n||0).toLocaleString('en-NG'),
  user(){return S.session&&S.session.kind==='user'?S.users.find(u=>u.id===S.session.id)||null:null},
  staff(){const s=S.session&&S.session.kind==='staff'?S.staff.find(u=>u.id===S.session.id):null;return s&&s.active?s:null},
  isBiz(){const u=this.user();return !!u&&u.type==='business'},
  off(q,biz=this.isBiz()){const t=CFG.tiers.find(t=>q>=t.min);let o=t?t.off:0;o=biz?Math.max(o,CFG.bizMinOff):o;return Math.min(o,CFG.maxStdOff)}, // standard discounts never exceed the 15% ceiling
  unit(p,q,biz){return Math.round(p.price*(1-this.off(q,biz)))},
  stockState(p){return p.stock<=0?'Out of Stock':p.stock<=p.low?'Low Stock':'In Stock'},
  prod(id){return S.products.find(p=>p.id===id)},
  log(action,detail){const st=this.staff(),u=this.user();S.audit.unshift({t:new Date().toISOString(),by:st?st.name+' ('+st.role+')':u?u.name:'system',action,detail});S.audit.length=Math.min(S.audit.length,300);save()},
  // Auth
  login(email,pass){const u=S.users.find(x=>x.email.toLowerCase()===email.trim().toLowerCase()&&x.pass===pass);if(!u)return false;S.session={kind:'user',id:u.id};save();return true},
  // Staff sign-in is checked on the server (/api/product-save, action "login") against the STAFF_USERS environment variable.
  // Only on localhost, when no server is running, does it fall back to the demo PINs in the seed data above.
  async staffLogin(id,pin){
    id=String(id||'').trim();pin=String(pin||'');if(!id||!pin)return {ok:false,msg:'Enter your staff ID and PIN.'};
    let who=null,msg='';
    try{
      const r=await fetch('/api/product-save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'login',auth:{id,pin}})});
      let j=null;try{j=await r.json()}catch(e){}
      if(j&&j.ok)who=j;else if(j&&j.error)msg=j.error;else if(!DEV)msg='Sign-in service is not reachable. Try again.';
    }catch(e){if(!DEV)msg='No connection. Check your network and try again.'}
    if(!who&&!msg){const d=S.staff.find(x=>x.id===id&&x.pin===pin&&x.active);if(d)who={id:d.id,name:d.name,role:d.role};else msg='Wrong staff ID or PIN.'}
    if(!who)return {ok:false,msg};
    let s=S.staff.find(x=>x.id===who.id);
    if(!s){s={id:who.id,name:who.name,role:who.role,active:true,code:'',sub:''};S.staff.push(s)}
    else if(s.active===false)return {ok:false,msg:'This account is suspended.'};
    s.name=who.name;s.role=who.role;
    S.session={kind:'staff',id:s.id};save();this.log('Staff sign-in',s.name);return {ok:true}},
  register(d){if(S.users.some(u=>u.email.toLowerCase()===d.email.toLowerCase()))return 'That email already has an account. Sign in instead.';const u={id:'U'+Date.now(),addresses:d.addr?[d.addr]:[],wishlist:[],points:0,...d};S.users.push(u);S.session={kind:'user',id:u.id};save();return ''},
  logout(){S.session=null;save()},
  // Cart + pricing
  calc(d){const biz=d.biz!==undefined?d.biz:this.isBiz();
    const units=d.lines.reduce((a,l)=>a+l.qty,0);
    const items=d.lines.map(l=>{const p=this.prod(l.id),q=CFG.tierBasis==='order'?units:l.qty;return{id:p.id,name:p.name+' '+p.size,qty:l.qty,retail:p.price,unit:this.unit(p,q,biz),off:this.off(q,biz)}});
    const retail=items.reduce((a,i)=>a+i.retail*i.qty,0),sub=items.reduce((a,i)=>a+i.unit*i.qty,0);
    const pr=S.promos.find(x=>x.code===(d.promo||'').trim().toUpperCase());
    const promoOff=pr?Math.round(sub*pr.pct/100):0,after=sub-promoOff;
    const ship=!items.length?0:after>=CFG.freeShipAbove?0:(CFG.zones[d.zone]??7000);
    return{items,retail,sub,tierOff:retail-sub,pr,promoOff,after,ship,total:after+ship}},
  cartCalc(){return this.calc({lines:S.cart,promo:S.promo,zone:S.zone})},
  addCart(id,q=1){const p=this.prod(id);if(!p||p.stock<=0)return false;const l=S.cart.find(x=>x.id===id);if(l)l.qty=Math.min(p.stock,l.qty+q);else S.cart.push({id,qty:Math.min(p.stock,q)});save();return true},
  // Orders
  createOrder(d){const c=this.calc(d),rep=d.rep||(c.pr&&c.pr.staff)||'',rs=S.staff.find(x=>x.id===rep),u=this.user();
    c.items.forEach(i=>{const p=this.prod(i.id);p.stock=Math.max(0,p.stock-i.qty)});
    const o={id:'EMV-2026-'+(++S.seq),date:new Date().toISOString(),customerId:d.customerId??(u?u.id:null),name:d.name,email:d.email,phone:d.phone,biz:d.biz!==undefined?(d.bizName||''):(u&&u.biz)||'',address:d.address,zone:d.zone,items:c.items,retail:c.retail,tierOff:c.tierOff,promoCode:c.pr?c.pr.code:'',promoOff:c.promoOff,shipping:c.ship,total:c.total,method:d.method,payStatus:'Unpaid',status:'Pending Payment',rep,subaccount:(rs&&rs.sub)||(u&&u.type==='business'&&d.distributor?CFG.distributorSubaccount:''),rider:'',waybill:'',receipt:d.receipt||'',ref:'',trail:[{t:new Date().toISOString(),s:'Order placed'}]};
    S.orders.unshift(o);this.log('Order created',o.id+' '+this.fmt(o.total)+(rep?' rep '+rs.name:''));save();return o},
  markPaid(id,ref){const o=S.orders.find(x=>x.id===id);if(!o||o.payStatus==='Paid')return;o.payStatus='Paid';o.ref=ref||'';if(o.status==='Pending Payment')o.status='Confirmed';o.trail.push({t:new Date().toISOString(),s:'Payment received'});
    const u=S.users.find(x=>x.id===o.customerId);if(u)u.points+=Math.floor(o.total/1000);this.log('Payment confirmed',o.id);save()},
  setStatus(id,status,extra={}){const o=S.orders.find(x=>x.id===id);if(!o)return;Object.assign(o,extra);if(status&&status!==o.status){o.status=status;o.trail.push({t:new Date().toISOString(),s:status})}this.log('Order updated',o.id+' → '+o.status+(o.waybill?' waybill '+o.waybill:'')+(o.rider?' rider '+o.rider:''));save()},
  // Catalog sync: products.json in the GitHub repo is the source of truth for product details and photos.
  // Stock, batch and expiry stay under local control after a product first appears (they change with every sale and production run).
  mergeCatalog(remote){
    const next=remote.map(rp=>{
      const lp=S.products.find(p=>p.id===rp.id);
      if(!lp)return{...rp};
      const m={...rp,stock:lp.stock,low:lp.low,batch:lp.batch,expiry:lp.expiry};if(!rp.img)delete m.img;return m});
    S.products=next;S.cart=S.cart.filter(l=>next.some(p=>p.id===l.id));save()},
  async syncCatalog(){
    try{
      const c=new AbortController(),t=setTimeout(()=>c.abort(),4000);
      const r=await fetch('/products.json',{cache:'no-store',signal:c.signal});clearTimeout(t);
      if(!r.ok)return false;
      const remote=await r.json();
      if(!Array.isArray(remote)||!remote.length)return false;
      E.mergeCatalog(remote);return true;
    }catch(e){return false} // offline or file missing: keep whatever is already stored
  },
  reset(){localStorage.removeItem(KEY);S=seed();save()}
};
})();
