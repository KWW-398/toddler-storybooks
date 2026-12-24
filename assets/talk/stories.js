
const titles=['Wait for Duck!','Is This My Hat?','Knock, Knock, Good Night'];
const blurb=['Drive the train','Fix a silly mistake','Ask a question'];

const turn=(speaker,words,tip,...choices)=>({speaker,words,tip,choices});
function page(s){
const place=s.place==='pond'?'the pond':'Bear’s house';
const color=s.color==='red'?'red':'blue';
return [
{
start:turn('Duck','Wait! Wait for me!', 'Hold up your palm. Wait a few seconds for a sign, a sound or a word. Tap what fits.',['Stop!','stop'],['Toot toot!','hoot']),
stop:turn('Duck','You stopped! Can I ride too?', 'Nod or pat an imaginary seat. If your child says “yes,” try “Yes, hop in!”', ['Hop in!','ride'],['A hug first!','hug']),
hoot:turn('Duck','I heard you! Can I ride too?', 'Cup your hand to your ear. Even a tiny nod can mean “Hop in!”', ['Hop in!','ride'],['A hug first!','hug']),
hug:turn('Duck','Mmm, a hug! Is there room for me?', 'Offer a cuddle or hug a toy. Pat the seat beside you and wait.', ['Hop in!','ride']),
ride:turn('Duck','I’m in! Where shall we go?', 'Offer “Pond or Bear’s house?” If your child invents a place, pretend you see it along the way.', ['Pond','ready',{place:'pond'}],['Bear’s house','ready',{place:'house'}]),
ready:turn('Little Rabbit',`To ${place}! Ready, set…`,'Wait with both hands on the wheel. Let a look, a push or “go” start the train.', ['Go!','arrive'],['Wait!','wait']),
wait:turn('Little Rabbit','We’ll wait. You tell us when!', 'Hold still. Let your child decide when to go. If they stay quiet, whisper “go” together.', ['Go!','arrive']),
arrive:turn('Duck',s.place==='pond'?'Splash! My pond!':'Hello, Bear! We came to see you!', 'Join in with a splash or a wave. Pause before offering another ride.', ['Another ride!','ride'],['Bye!','bye']),
bye:turn('Duck','Bye, driver! Thanks for the ride!', 'Put the screen down. Be a train with your arms. Let your child stop and start you.')
},
{
start:turn('Bear','Look at my new hat!', 'Give Bear a serious voice. Wait for a laugh, a head shake or a correction. Follow the joke.', ['A boot!','foot'],['Nice hat!','joke']),
joke:turn('Bear','It smells like toes! Where should it go?', 'Wiggle your toes. Go along with a silly answer before offering a place for the boot.', ['On your foot!','choose',{boot:'foot'}],['On the floor!','choose',{boot:'floor'}]),
foot:turn('Bear','A boot? Oh! Where does it go?', 'Point to your foot. If your child says “foot,” you can say “On your foot!”', ['On your foot!','choose',{boot:'foot'}],['On the floor!','choose',{boot:'floor'}]),
choose:turn('Bear',s.boot==='foot'?'It fits! Which hat can I wear?':'Down it goes! Which hat can I wear?', 'Follow their point to a hat. Offer the words “red hat” and “blue hat” if needed.', ['Red hat','ready',{color:'red'}],['Blue hat','ready',{color:'blue'}]),
ready:turn('Bear',`My ${color} hat! On my tummy?`, 'Pat your tummy. Leave room for “No!”, “Head!” or a mischievous “Yes!”', ['No, head!','fit'],['Yes!','belly']),
belly:turn('Bear','My tummy is dry. My ears are wet!', 'Touch your ears and look puzzled. Let your child tell Bear where to move the hat.', ['Up!','fit'],['On your head!','fit']),
fit:turn('Bear','Dry ears! Would you like a turn?', 'Pause with your hands out. Model “My turn!” just once if it helps.', ['My turn!','share'],['You keep it!','offer']),
share:turn('Bear',`Here’s the ${color} hat. Your turn!`, 'Offer a real hat or a cloth. Wait for “me” or a reach. Then put it on your own elbow and see what happens.'),
offer:turn('Bear','Thank you! Let’s splash in the rain!', 'Use your hands to make raindrops. Let your child tell you where they land.')
},
{
start:turn('Someone outside','Knock, knock!', 'Knock twice. Cup a hand to your ear. Model “Who’s there?” once if the game is new.', ['Who’s there?','clue'],['Come in!','duck']),
clue:turn('A little voice','Quack, quack! Can I come in?', 'A quack counts. Echo it and leave room for your child to call Duck in.', ['Come in!','duck'],['Duck!','duck']),
duck:turn('Duck','Hello! I came to say good night.', 'Wave. Let your child greet Duck or jump straight to a sleepy voice.', ['Hi, Duck!','duckHi'],['Night, Duck!','second']),
duckHi:turn('Duck','Hi! I hear someone else…', 'Turn toward the door. Let a tap or a whisper bring the next visitor.', ['Listen!','second']),
second:turn('Someone outside','Knock, knock!', 'Try a lower knocking sound. This time, wait to see if the question comes from your child.', ['Who’s there?','clue2'],['Come in!','bear']),
clue2:turn('A deep voice','Grrr. My paws are cold!', 'Give your child a moment to guess or invite the visitor in.', ['Bear!','bear'],['Come in!','bear']),
bear:turn('Bear','Hello! Can I have a good-night hug?', 'Offer a hug or a wave. Either answer is welcome.', ['A hug!','bearHi'],['A wave!','swap']),
bearHi:turn('Bear','So warm! Thank you.', 'Cuddle a toy. Whisper that it is your child’s turn to knock.', ['My turn!','swap']),
swap:turn('Little Rabbit','Your turn. You knock!', 'Let your child knock on a cushion or say the words. Tap when you hear their knock.', ['Knock, knock!','you']),
you:turn('Little Rabbit','Who’s there?', 'Leave this open. Accept a name, an animal sound or “me.” Say their answer back in character.', ['It’s me!','come'],['Someone else!','come']),
come:turn('Little Rabbit','Come in! We saved you a spot.', 'Say your child’s name or their invented character’s name. Let them tuck everyone in.', ['Good night!','end']),
end:turn('All together','Good night. Sweet dreams!', 'With the screen down, knock from behind a cushion. Let your child ask the question or be the visitor.')
}
][s.book][s.node];
}

