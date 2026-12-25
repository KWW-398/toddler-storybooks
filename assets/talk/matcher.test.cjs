// Run with node matcher.test.cjs next to stories.js and matcher.js.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({});
for(const f of ['stories.js','matcher.js']) vm.runInContext(fs.readFileSync(__dirname+'/'+f,'utf8'),ctx,{filename:f});
const {page,matchReply}=ctx;
const seen=new Set(), broken=[];
let total=0,buttons=0;
function expect(state,phrase,index) {
  total++;
  const got=matchReply(state,phrase);
  if(got!==index) broken.push({state,phrase,index,got});
}
function check(s) {
  const key=JSON.stringify(s);
  if(seen.has(key)) return;
  seen.add(key);
  const p=page(s);
  expect(s,p.words,-1);
  for(const ignore of ['',null,'  ','Um','Again!','HOME.','Which one?','...','Who should go?']) expect(s,ignore,-1);
  if(p.choices.length===2) expect(s,p.choices.map(a=>a[0]).join(' or '),-1);
  p.choices.forEach(([label,node,change],idx)=>{
    buttons++;
    expect(s,label,idx);
    expect(s,label.toUpperCase().replace(/[.!?]/g,''),idx);
    expect(s,label+' please',idx);
    check({...s,node,...change});
  });
}
for(let book=0;book<3;book++) check({book,node:'start'});
const sample=[
 [0,'start',0,'Stop the train','wait','wait for Duck','slow down'],
 [0,'start',1,'choo choo','too too','two two','toot','blow the whistle','tutu'],
 [0,'start',-1,'Wait! Wait for me!','Do you want me to stop?','stop or toot toot','toot stop'],
 [0,'stop',0,'Yes, hop in!','You can get on','all aboard','sure','come on Duck'],
 [0,'stop',1,'a hug first','give him a hug','yes, a cuddle first'],
 [0,'stop',-1,'no','can I ride too','no hugs','no hug'],
 [0,'hoot',0,'okay','come on in'],
 [0,'hug',0,'yes','There is room!'],
 [0,'ride',0,"Duck's home",'to the pond','pon','Lets go swimming at the pond'],
 [0,'ride',1,'bear house','let’s go to Bear’s house','bare','see the bear','pond, I mean, Bear'],
 [0,'ride',-1,'Where should we go?','pond bear','water or house','I don’t want the pond'],
 [0,'ready',0,'go go go','ready set GO!','Let’s go'],
 [0,'ready',1,'No, wait','hold on!','not yet','don’t go','stop'],
 [0,'wait',0,'go train go','Go now!','I’m ready'],
 [0,'wait',-1,'stop','wait','not yet','don’t go'],
 [0,'arrive',0,'another ride','more please','one more time'],
 [0,'arrive',1,'all done','no more rides','bye bye','goOdBye'],
 [1,'start',0,'No, Bear!','No. It’s a boot','shoe','that’s not a hat'],
 [1,'start',1,'nice','yes','a silly hat','looks great'],
 [1,'foot',0,'on your feet','toes','my foot'],
 [1,'joke',1,'the floor','down on the ground'],
 [1,'choose',0,'the red one','read hat','blue, actually red'],
 [1,'choose',1,'blue please','a blue one','not the red one, the blue one'],
 [1,'choose',-1,'red and blue','red or blue','not blue','do you want red'],
 [1,'ready',0,'No!','your head','not on your tummy','up there'],
 [1,'ready',1,'yes!','belly','on your tummy'],
 [1,'belly',0,'Up up up!'],
 [1,'belly',1,'on his head','put it on your head'],
 [1,'fit',0,'my turn','me','yes please','let me wear it'],
 [1,'fit',1,'No, you keep it','for you','no thank you','your turn'],
 [2,'start',0,'who','who is there','whose there'],
 [2,'second',1,'open the door','come on in','come inside!'],
 [2,'clue',0,'yes','come in duck'],
 [2,'clue',1,'quack quack','duckie'],
 [2,'duck',0,'hi','hello duck'],
 [2,'duck',1,'goodnight duck','night night!'],
 [2,'duckHi',0,'listen','knock knock'],
 [2,'clue2',0,'Bear!','bare','grrrr'],
 [2,'clue2',1,'come in Bear','open the door!'],
 [2,'bear',0,'yes','give Bear a hug'],
 [2,'bear',1,'no','no hugs','wave bye bye'],
 [2,'bearHi',0,'my turn','Let me do it!'],
 [2,'swap',0,'knock','nock nock'],
 [2,'you',-1,'Who’s there?','Who is there','knock knock','um','replay'],
 [2,'you',0,'me','It’s me'],
 [2,'you',1,'Pip','It is a monkey','quack quack','another visitor'],
 [2,'come',0,'goodnight','sweet dreams','nighty night','bye'],
];
for(const [book,node,index,...phrases] of sample)for(const phrase of phrases)expect({book,node},phrase,index);
console.log({states:seen.size,buttons,total,failures:broken.length});
assert.deepEqual(broken,[]);
