// The lesson reward is decided by comparing the account's own balance before and after a lesson.
// Only a real increase celebrates, with the real delta; an unchanged balance, an unread balance and
// a lesson finished twice award nothing. Fixture-free: the reading rules take their sources as
// arguments, so this runs in node without a browser.
const {test}=require('node:test'),assert=require('assert/strict'),path=require('path'),{pathToFileURL}=require('url');
const mod=pathToFileURL(path.resolve(__dirname,'../../js/gem-balance.js')).href;
(async()=>{
const {gemReward,readGemBalance}=await import(mod);

test('a balance that went up celebrates with the real delta',()=>{
 assert.deepEqual(gemReward(2,3),{gems:1,balance:3});
 assert.deepEqual(gemReward(0,5),{gems:5,balance:5});
});
test('a lesson that awards nothing never celebrates',()=>{
 assert.equal(gemReward(2,2),null);
 assert.equal(gemReward(0,0),null);
 assert.equal(gemReward(3,2),null,'a lower balance is not a reward');
});
test('an unread balance never celebrates',()=>{
 assert.equal(gemReward(null,3),null);
 assert.equal(gemReward(2,null),null);
 assert.equal(gemReward(undefined,undefined),null);
 assert.equal(gemReward(NaN,3),null);
});
test('the wallet is read first, the profile stars are the fallback',async()=>{
 const wallet=async()=>({ok:true,wallet:{known:true,stars:7,xp:70,level:1}});
 assert.equal(await readGemBalance({uid:'u1',loadAccountProgress:wallet,getUserProfile:async()=>({stars:99})}),7);
 const noWallet=async()=>({ok:true,wallet:{known:false}});
 assert.equal(await readGemBalance({uid:'u1',loadAccountProgress:noWallet,getUserProfile:async()=>({stars:4})}),4);
});
test('a failed or unknown read is null, not zero',async()=>{
 assert.equal(await readGemBalance({uid:'u1',loadAccountProgress:async()=>{throw new Error('network')},getUserProfile:async()=>{throw new Error('nope')}}),null);
 assert.equal(await readGemBalance({uid:'u1',loadAccountProgress:async()=>({ok:false,reason:'network'}),getUserProfile:async()=>({})}),null);
 assert.equal(await readGemBalance({}),null);
 assert.equal(await readGemBalance({uid:null,loadAccountProgress:async()=>({ok:true,wallet:{known:true,stars:9}}),getUserProfile:async()=>({stars:1})}),1,'no signed-in account falls through to the profile read');
});
console.log('lesson gem reward rules ok');
})().catch(e=>{console.error(e);process.exit(1)});
