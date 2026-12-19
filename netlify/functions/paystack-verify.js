// Server-side payment verification. Set PAYSTACK_SECRET_KEY in Netlify > Site settings > Environment.
// Call: GET /api/paystack-verify?ref=EMV-2026-1001-123  (never put the secret key in front-end code)
exports.handler=async(e)=>{
  const ref=(e.queryStringParameters||{}).ref;
  if(!ref)return{statusCode:400,body:JSON.stringify({error:'ref required'})};
  try{
    const r=await fetch('https://api.paystack.co/transaction/verify/'+encodeURIComponent(ref),{headers:{Authorization:'Bearer '+process.env.PAYSTACK_SECRET_KEY}});
    const j=await r.json();
    return{statusCode:200,headers:{'Content-Type':'application/json'},body:JSON.stringify({paid:j.data&&j.data.status==='success',amount:j.data&&j.data.amount/100,reference:ref})};
  }catch(err){return{statusCode:502,body:JSON.stringify({error:'verification failed'})}}
};
