// Each index corresponds to the visible buttons at this turn only. Call with a
// final recognition result. A miss leaves the same buttons available.
function matchReply(s, text) {
  if (!s || typeof text !== 'string') return -1;
  function normalize(value) {
    return value.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }
  let t = normalize(text);
  // Reader controls are never answers, including in lower-ranked alternatives.
  if (!t || !/[a-z]/.test(t) || t==='again' || t==='home') return -1;
  if (typeof page === 'function') {
    const current = page(s);
    if (!current || !current.choices.length || t === normalize(current.words)) return -1;
  }
  // Do not pick up an adult reading the options or a character's question.
  if (/\b(?:or|either|which|shall|should)\b/.test(t) ||
      /^(?:can i|may i|do you want|would you like|do you think|what about)\b/.test(t)) return -1;
  // Honor explicit corrections. Otherwise prefer waiting to guessing.
  t = t.split(/\b(?:actually|i mean|i meant|instead i want)\b/).pop().trim();
  t = t.replace(/\b(?:not|dont want) (?:the )?(?:red|blue)(?: hat| one)? (?=(?:the )?(?:red|blue)\b)/, '');
  const yes = /\b(?:yes|yeah|yep|yup|ya|sure|ok|okay|of course|all right|alright)\b/;
  const no = /\b(?:no|nope|nah|not|dont|dont want|no thanks|no thank you)\b/;
  const enter = /\b(?:come (?:on )?in|come inside|come on|open|let (?:him|her|them) in|welcome|enter|in you come)\b/;
  const who = /\b(?:who|whos|whose|whoo|hoo|hu)\b/;
  const knock = /\b(?:knock|knocks|knocking|knockknock|nock|knok|toc toc|knockity knock|knocka knocka)\b/;
  const hug = /\b(?:hug|hugs|huggy|huggies|cuddle|cuddles|snuggle|squeeze)\b/;
  const night = /\b(?:night|nights|nighty|goodnight|goodnite|nite|nightnight|nighty night|sleep|sleep tight|sweet dreams|bye|goodbye)\b/;
  const head = /\b(?:head|hair|ears|noggin|hat on top)\b/;
  const mine = /\b(?:my turn|mine|me|i do|i will|ill do it|let me|i want|i can)\b/;
  const hop = /\b(?:hop|hopping|jump|climb|in|on board|aboard|board|come on|ride|room|get on)\b/;
  const negated = /\b(?:not|never|dont|do not|wont|cant|cannot|stop saying)\b/.test(t);
  const pick = (a,b) => {
    const left = a.test(t), right = b && b.test(t);
    return left && right ? -1 : left ? 0 : right ? 1 : -1;
  };
  const affirm = () => pick(yes, no);
  const invite = () => enter.test(t) || yes.test(t);
  switch (s.book) {
    case 0:
      switch (s.node) {
        case 'start':
          if (negated) return -1;
          return pick(/\b(?:stop|stop it|stopper|wait|stay|hold on|slow down|stahp|stomp)\b/,
                      /\b(?:toot|toots|too too|two two|tutu|tootie|toot toot|choo|choochoo|chew chew|choo choo|beep|honk|whistle|horn|hoot)\b/);
        case 'stop':
        case 'hoot':
          if (negated || /\bno hugs?\b/.test(t)) return -1;
          if (hug.test(t)) return 1; // "Yes, a hug first."
          return hop.test(t) || affirm() === 0 ? 0 : -1;
        case 'hug':
          if (no.test(t)) return -1;
          return hop.test(t) || yes.test(t) ? 0 : -1;
        case 'ride':
          if (negated) return -1;
          return pick(/\b(?:pond|ponds|pon|pound|water|lake|ducks? home|splash|swim)\b/,
                      /\b(?:bear|bears|bare|bares|house|houseboat|teddy)\b/);
        case 'ready':
        case 'wait': {
          const go = /\b(?:go|gooo+|gogo|start|move|now|lets ride|choo|choochoo|choo choo|toot)\b/;
          const wait = /\b(?:wait|weight|wait a minute|stop|hold on|hang on|not yet|not now|slow down|pause|stay|hold up)\b/;
          if (/\b(?:dont go|do not go|not yet|not now|not ready)\b/.test(t)) return s.node === 'ready' ? 1 : -1;
          if (negated) return -1;
          if (s.node === 'wait') return !wait.test(t) && (go.test(t) || /\b(?:ready|when)\b/.test(t)) ? 0 : -1;
          return pick(go,wait);
        }
        case 'arrive':
          if (/\b(?:no more|no thanks|no thank you|no more rides)\b/.test(t)) return 1;
          if (negated) return -1;
          return pick(/\b(?:again|another|one more|more|ride|rides|train|once more|go again|lets go)\b/,
                      /\b(?:bye|byebye|goodbye|good bye|buy buy|done|finish|finished|stop|see you|see ya|all done|end)\b/);
      }
      break;
    case 1:
      switch (s.node) {
        case 'start': {
          const boot = /\b(?:boot|boots|bootie|booty|shoe|shoes|wellies|welly|foot|wrong)\b/;
          const nice = /\b(?:nice|pretty|cool|love|cute|funny|silly|great|beautiful|good|lovely|like|awesome|perfect|wow)\b/;
          if (/\b(?:not|isnt|is not|no) (?:a |your |my )?(?:hat|cap)\b/.test(t)) return 0;
          if (negated) return -1;
          if (boot.test(t)) return 0;
          if (nice.test(t) || yes.test(t)) return no.test(t) ? -1 : 1;
          return no.test(t) ? 0 : -1;
        }
        case 'joke':
        case 'foot':
          if (negated) return -1;
          return pick(/\b(?:foot|feet|foots|toes|toe|leg|legs|footie|footy)\b/,
                      /\b(?:floor|ground|down|flor|door mat|mat|carpet|rug)\b/);
        case 'choose':
          if (negated) return -1;
          return pick(/\b(?:red|reddish|read)\b/,/\b(?:blue|blew|blu|boo)\b/);
        case 'ready':
          if (/\b(?:not|no|never) (?:on )?(?:your |the |my )?(?:tummy|belly|stomach)\b/.test(t)) return 0;
          if (negated && head.test(t)) return -1;
          if (head.test(t) || /\b(?:up|higher|top)\b/.test(t)) return 0;
          if (/\b(?:tummy|belly|stomach)\b/.test(t)) return 1;
          return pick(no, yes);
        case 'belly':
          if (negated) return -1;
          if (head.test(t)) return 1;
          return pick(/\b(?:up|upwards|top|higher|lift|raise|move)\b/);
        case 'fit':
          if (/\b(?:keep|your turn|bear can|for you|you wear|on you|yours)\b/.test(t)) return negated ? -1 : 1;
          if (no.test(t)) return 1;
          return mine.test(t) || yes.test(t) || /\b(?:please|turn|try it on)\b/.test(t) ? 0 : -1;
      }
      break;
    case 2:
      switch (s.node) {
        case 'start':
        case 'second':
          return negated ? -1 : pick(who, enter);
        case 'clue':
          if (negated) return -1;
          if (invite()) return 0;
          return /\b(?:duck|duckie|ducky|ducks|quack|quacking|quackquack|ack ack)\b/.test(t) ? 1 : -1;
        case 'duck':
          return pick(/\b(?:hello|hi|hey|howdy|hiya|welcome|hullo)\b/,night);
        case 'duckHi':
          return knock.test(t) || who.test(t) || /\b(?:listen|listening|hear|sound|hush|shh|quiet|someone|another|door|again)\b/.test(t) ? 0 : -1;
        case 'clue2':
          if (negated) return -1;
          if (invite()) return 1;
          return pick(/\b(?:bear|bare|bears|teddy|gr+r*|roar|growl)\b/);
        case 'bear':
          if (no.test(t)) return 1;
          if (/\b(?:wave|waving|bye|bye bye|goodbye|night|nighty|goodnight)\b/.test(t) && !hug.test(t)) return 1;
          return hug.test(t) || yes.test(t) ? 0 : -1;
        case 'bearHi':
          return !no.test(t) && (mine.test(t) || knock.test(t) || /\b(?:my go|turn|thank you|youre welcome|welcome|next please)\b/.test(t)) ? 0 : -1;
        case 'swap':
          return negated ? -1 : pick(knock);
        case 'you':
          // A final response can be an invented visitor. Never persist a name.
          if (who.test(t) || knock.test(t) || /^(?:uh+|um+|hmm+|huh|what|there|its|i am|hello|no|yes|listen|please|okay|back|next|replay|again|start over|voice off|stop)$/.test(t)) return -1;
          if (/\b(?:me|myself)\b/.test(t)) return 0;
          return t.split(' ').length <= 6 ? 1 : -1;
        case 'come':
          return negated ? -1 : pick(night);
      }
  }
  return -1;
}
