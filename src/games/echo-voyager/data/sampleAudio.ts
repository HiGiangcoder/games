import type { VoiceAccent } from '../engine/types';
import { stripPunctuation } from '../engine/text';

/**
 * Pre-narrated model lines for Echo Voyager (neural voices, US / UK / AU).
 * Generated from the phrase, speed-prompt and dialogue data; regenerate the
 * clips and this index together when new speaking lines are added.
 *
 * Format: `<normalised text>|us=<clip>,uk=<clip>,au=<clip>`.
 */
const AUDIO_INDEX = `
hi could i get a large iced latte please|au=dc40f7eafe4b,uk=9b18b57e84b3,us=9e397ff52ae9
excuse me where is the nearest train station|au=4ab296095883,uk=020536a34141,us=e29344d85f8b
i'd love to but i'm really busy tonight|au=20656e910259,uk=332f1f5d1902,us=b83c092b419d
can you recommend a good place for breakfast|au=fc6811a60d54,uk=25f978f2cdf6,us=831e78d12480
sorry i didn't catch that could you say it again|au=bac7ab99556d,uk=3b8f47ade54a,us=dd15946c4be7
it was nice meeting you have a great evening|au=59bd5d8bf13e,uk=bd3d5777a508,us=60d0add1ab54
to be honest i've never tried vietnamese coffee before|au=2d92ee8577f8,uk=f33df45803da,us=2f12f9a7320c
i'm thinking of taking a short trip next weekend|au=319286d3100b,uk=f72279f3feb5,us=83c798509c80
do you mind if i open the window for a minute|au=ca86e6e71d73,uk=ec51b8cc8ebc,us=bed1b30a91d2
the flight was delayed so i missed my connection|au=0402308f0014,uk=e3a53a79b514,us=581d9ff45b6b
i'd rather stay in tonight and watch a movie|au=8e5dc3a562ac,uk=22996a1d5f74,us=003dff2ae2d1
that sounds like a great idea but i'm not sure i can make it|au=3e01a9734e94,uk=4ae527746f33,us=7d74e166bc68
if i had more free time i would probably learn to play the guitar|au=cff38eafbccd,uk=9b673face075,us=1a257e7f28a7
i couldn't agree more the ending completely caught me off guard|au=2cd873b3e1cb,uk=b4d7ec53dbef,us=7d76f5203080
from my point of view remote work has more benefits than drawbacks|au=7a0c0cba0e23,uk=7dca6f75dd33,us=75be60d5da02
we need to come up with a solution before the deadline on friday|au=1fbdc71e46e6,uk=c145c128fbd3,us=f452103bd04e
i was wondering whether you could walk me through the onboarding process|au=3d383b6322d3,uk=911a54715539,us=90c37acb6fed
although the app is user-friendly it still lacks a proper dark mode|au=e9dce193b503,uk=8524477b8ad8,us=16b699c928fb
had i known about the traffic i would have left an hour earlier|au=11f415ce07b8,uk=ee0c7336fc81,us=9c7e69b924f5
the proposal is compelling but i'm concerned about the long-term costs|au=5e56b74c22a9,uk=98fa95f52f19,us=9d72e70dc914
what strikes me most is how effortlessly she commands the room|au=ba121ad8b593,uk=48a3654b5c14,us=3087af1f2cc0
it's not so much a technical issue as a matter of communication|au=ee7e55c65a75,uk=b93856e41a4a,us=86407d34f624
we should be cautious about jumping to conclusions at this stage|au=0a451b5cbf6f,uk=ebb4f06259ca,us=70a146a77da4
i'd argue that the benefits considerably outweigh the initial inconvenience|au=9b8da9143c34,uk=92f7b6ae757f,us=41ff11c7f2a8
could you speak a little more slowly please|au=459274c494c2,uk=ba796c77d99e,us=2fd91a66e908
i'm looking for somewhere to buy a sim card|au=6bc4e7072e1a,uk=c6384343fb27,us=4dc19e438207
i've been meaning to call you but this week got away from me|au=7650f55698cc,uk=56ee98484d2d,us=9900ef05e438
do you know if the museum is open on sundays|au=011c6e99f0e0,uk=d62f6c2f3ef7,us=125829399d7a
what i find most frustrating is how vague the feedback was|au=4eed9890371b,uk=927164cc595d,us=3232889d63d9
it is worth considering how this change affects quieter users|au=db0dc5516b9f,uk=fd509b212507,us=e5dcf1fc3610
rarely have i seen a team recover so gracefully from a setback|au=73714a7d6c51,uk=d0331e931784,us=f2027a669a63
there is a fine line between confidence and overconfidence|au=6582fb4a4350,uk=b8ef45bc47c2,us=d992af912f0f
she sells seashells by the seashore|au=09f58c9725c2,uk=ba8863dda572,us=2c3cb6a05215
red lorry yellow lorry red lorry yellow lorry|au=fe575cc78769,uk=ace79cb19884,us=d88072a41206
how much wood would a woodchuck chuck if a woodchuck could chuck wood|au=933a3aa4f564,uk=dc5ec504e8f2,us=69ebd116f4bd
peter piper picked a peck of pickled peppers|au=9d050778d0f1,uk=738e5d35a3af,us=57d48a3750b0
the sixth sick sheikh's sixth sheep's sick|au=c48a3cff4389,uk=bc933af119ec,us=c6c97904bde4
unique new york you know you need unique new york|au=df052e5c3d3e,uk=43a788c3a523,us=52621a4fa397
betty botter bought some butter but the butter was bitter|au=56a336b89204,uk=ef98ab6ae491,us=689664eb385c
thirty-three thieves thought that they thrilled the throne|au=ab681acfc16b,uk=b0b4fb29acef,us=f7e6dc28efcd
i always carry my phone and a power bank|au=2edb44d8485c,uk=ae8d26354a2c,us=3d5664eb5b93
i usually drink a glass of water and check my phone|au=465aabf8a176,uk=0c9b93bb0919,us=c9253e40f379
a hot bowl of noodle soup makes me feel at home|au=d65ab088c4e6,uk=47215a558f9b,us=10bb7d9440e4
i would take them to the night market by the river|au=da6592e3ef0b,uk=d1be3eaebaca,us=be11dd5f9500
i stayed home cooked pasta and watched a movie|au=dff67ec73a0d,uk=96d778b0d2b8,us=44c74f180e0d
i would love to learn how to play the guitar|au=9665c3a6380a,uk=6bc6b944d07e,us=6c7487767737
speak a little every day and do not fear mistakes|au=31e80cf10805,uk=13609447184f,us=637d21bde81b
i listen to quiet lo-fi piano while i work|au=3f5a88dbbddf,uk=6aa28b127fd3,us=2afea8567497
a voice message from my sister made me smile yesterday|au=5ce750016b5f,uk=15630d888f55,us=7ae41b0c99cb
quiet green and full of friendly dogs|au=8619b28b0770,uk=a3c362b741bb,us=b128ce367ce3
i always open the weather app before i get out of bed|au=f21d1747370b,uk=73d2ce735ddd,us=2740924aabf4
it's freezing cold today|au=95305a6b2382,uk=b68834d9d884,us=70d36e6baf71
this restaurant is really cheap and affordable|au=d3f258417ed6,uk=583272dd264f,us=c2e633e3f8e9
the meeting starts quite late tomorrow|au=37c79ddf206f,uk=b419405aec72,us=be77deac2b70
the music in this cafe is lovely and quiet|au=9814748b3861,uk=d5a7fd6c209b,us=d66429ac9bd3
this exercise is surprisingly difficult|au=c2a0b2eeabc5,uk=962e6fad3103,us=75d72f08e027
i really hate waking up at five in the morning|au=00f7f3512796,uk=069afbf75838,us=f99900e0c9e0
the beach was completely empty yesterday|au=7190b39ed974,uk=60362e01171d,us=fda8306ab452
the train is moving incredibly slowly|au=13b46f2da4b8,uk=04d9ba7fe05f,us=85102c18a118
this laptop is really old and painfully slow|au=04568c0c2396,uk=1d6221ab9dae,us=6d14b958c7e0
my manager is extremely strict about deadlines|au=2a41fa5cd10f,uk=4ba452e7b21a,us=91a6ae43d7ad
if i had a free weekend i would travel to the mountains|au=1548d4381823,uk=011b3a2d824c,us=7e9501465344
the best way to learn a language is to speak it every day|au=5d61b7a4378d,uk=e7b7dfd456d4,us=71fcbee05fe2
tomorrow i am going to meet a friend for coffee|au=6fc6097195e6,uk=b732b4af10f3,us=ff0c64a9c861
my ideal cafe would have quiet music and soft window seats|au=c8bc583b1cea,uk=27d3ffb60f32,us=b3c8ffe90547
one technology i could not live without is my phone|au=c003a1c83cb6,uk=cfb89a661eaa,us=e0785ad18f97
in five years i hope i will speak english with confidence|au=371970aac554,uk=6ec76bd0adcd,us=cd6bbd2cc4b0
the dish i can cook best is garlic noodles with egg|au=b866e114f968,uk=2b9eef875902,us=87143263f3bc
a good friend is someone who listens without judging you|au=5cf1e4306420,uk=88b7705988c5,us=d2cc60986eb2
the best part of my morning is the first quiet cup of coffee|au=bbc5251c7a2f,uk=d264b4dbdf30,us=69d5c54501d4
if i could change one thing about my city i would add more parks|au=955ada2850ce,uk=7347429d4ff9,us=70925c61aab8
red lorry yellow lorry|au=bb0d0ec97546,uk=fe567c8d4301,us=d969b41a5ced
how much wood would a woodchuck chuck|au=10db04e8eb79,uk=8df5025b40d6,us=98f0b165653c
morning what can i get started for you today|au=ee221ff887ac,uk=26459a5cde09,us=a247e852dad0
sure would you like that to stay or to go|au=4790afa07918,uk=3996763b59b5,us=9af72bda2360
great choice that's four pounds fifty please|au=89e8036761f4,uk=35ce22e9dde5,us=a2375177b78b
you look a bit lost are you waiting for someone|au=e5a909f946c5,uk=278b00922536,us=abdf9a8d72bf
would you like some recommendations while you wait|au=87bdbbe9c64e,uk=79a500f2ea2f,us=4114a32e2d05
by the way where are you visiting from|au=d65f63a025d7,uk=e482a533db1b,us=d60f45c1b192
hi i think we're neighbours i just moved into 4b|au=b0e7c104bbdc,uk=3013a4a8f007,us=80eea53eb848
have you lived in this building long|au=a688ba07577d,uk=3a62daefcb8b,us=f32d8c3250dd
would you like to grab a coffee together sometime|au=c26fd7b289b8,uk=b78467b477dc,us=31272618baca
back again the rain really seems to follow you|au=1538ec2e6573,uk=e4f4be895001,us=8b0ccd847d90
are you meeting someone or is this a quiet solo visit|au=cd80de2daf75,uk=6f5b9d3c809f,us=7cb1dd21af47
tell your friend the cinnamon buns are fresh today|au=398f88e30600,uk=37837133df41,us=8f451bd64432
is this seat free every table in here has been taken by a book club tonight|au=958c086e8854,uk=34a703a77e2f,us=e4be764c4d7a
what kind of books do you usually read|au=d025d36af653,uk=287f15eae950,us=76b25d667943
would you like to join us next month we are reading a cozy mystery|au=b0adb082e2d6,uk=2c871a28c6f4,us=c3a588a9e1bc
good morning passport and booking reference please|au=2081635f1ef5,uk=f11d5aabdacc,us=644d4b3e23a2
your bag is two kilos over would you like to pay the fee or repack|au=7f44b73ef175,uk=5a85cab8808a,us=8db2e47b62c1
all set your gate is 32b boarding at ten forty|au=79dce57862ac,uk=333089b0bba6,us=a363b0048cf1
how can i help you today you look like you have had a long journey|au=2b8756c7a4f3,uk=89e224fb2167,us=3b0f577d3b8d
the next confirmed seat is tomorrow morning would standby work for you|au=e42828773814,uk=2701617c5cca,us=a9800be32916
one more thing do you have checked luggage|au=6d1a45993f55,uk=d8d205075ad3,us=0fb3916f8c9c
welcome to the skyline hotel do you have a reservation with us|au=84c8377e2213,uk=09315c0b8f1c,us=f0b51918a9e5
the city-view room is ready there is also a bay-view room for a small upgrade fee|au=02b9d38bea77,uk=f013515baf33,us=35b5574694e3
breakfast is on level three from six to ten anything else i can help with|au=e1b97509764c,uk=deb459ab055d,us=97ec5fb487f9
i am sorry your flight is overbooked would you take a later one|au=bc347e22721a,uk=332c6831674c,us=e8f7c5c7f987
i can offer the two o'clock flight or a voucher and an airport hotel|au=f4859d3e259b,uk=8b3f9804e555,us=d455d56d64ba
i have also added a meal voucher for the wait|au=316821cea458,uk=21ae15f07e92,us=cd07ce697327
good afternoon what is the purpose of your visit|au=bd2c0757c354,uk=5027261a176d,us=6a9139e0c040
how long do you plan to stay and where will you be staying|au=091be28dc51e,uk=279ce887a5ac,us=07dcbc52bfff
do you have anything to declare fresh food plants or wooden items|au=f1808c9a2126,uk=764bc84beb5e,us=a00da411ad3f
hey you are the friend of a friend right i am marcus what do you do on weekends|au=134c30affb08,uk=78870eca65b2,us=c096f63d17f3
i am thinking about a hiking trip on saturday ever been upstate|au=894ddae3c7b6,uk=57d58da2d455,us=2129a0e3a2e8
well should we swap numbers and figure it out later|au=80ac727d2f1e,uk=5fd08b88ba64,us=5054ad9927ca
we have a live jazz night on friday you should come unless you hate good music|au=1e8fe896bc8a,uk=f15c6ddf66c8,us=f9831faa9553
do you play anything yourself or are you strictly a listener|au=f5d55113f2f1,uk=f03be9c4186e,us=ad8c21b9aa51
actually i have a spare ticket want it|au=e0096fa14a13,uk=478bbd304d88,us=e1b2c3f7b665
i saw your presentation earlier your slides were really clear how long did they take|au=8bc33262a96d,uk=4a31e5d5915c,us=deca525159cf
would you like a second pair of eyes on the next version|au=1c291c8086a8,uk=6a20c8363b82,us=7d896dc9fe7f
by the way where did you learn to structure a story like that|au=47d257182f0a,uk=ffd895b61fa8,us=b8f39545acd6
you made it come in have you met anyone here yet|au=326dd1b5be1a,uk=80f0f0b4a55f,us=9005ed0c2f2d
what do you do when you are not at work|au=e55ab41d3822,uk=d3bbd40da7ae,us=5863bac01d80
there is a photo walk on sunday want to join|au=5e14c366a250,uk=aa30b5c63218,us=7d0f6f7ecc60
first time here i have not seen you at this gym before|au=d4f5a537c61a,uk=bdebab22441a,us=a5fcd06d896b
what got you into climbing|au=30996b234848,uk=a3212b15f025,us=4c54853cb060
want to try the blue route together i promise i will not laugh|au=e7b0a8e70729,uk=4406b47ba991,us=1cb7c42e0d5a
thanks for joining could you introduce yourself and tell me what you are working on now|au=9396836bd920,uk=8945dc3d6f45,us=23d5de785266
what part of that work gives you the most energy|au=b39a9f2a6258,uk=83133ec4b9a2,us=34cb3ca66591
great do you have any questions for me before we wrap up|au=906be2a13e1b,uk=741e144152bf,us=adef6ba4bb0d
walk me through the architecture of your last big project|au=9141071b218d,uk=032e14b671e6,us=f65dccfb7cd0
what was the hardest trade-off you had to make|au=55edc2bf59ec,uk=1fe5cb825e73,us=54a754909a83
if we gave you ownership of a new service how would you start|au=eff8d489d4f2,uk=ef00941f7a1d,us=52a23459b4f5
the client wants the new dashboard by friday can the team realistically deliver|au=a2b5ba6d17bf,uk=f1f9879d65c3,us=8660f5172d86
what is the main risk if we keep friday|au=a0ecde1352c2,uk=93b62f9ddd23,us=3002b39a331b
how should we explain the new plan to the client|au=80e483476ac7,uk=3b54c6cc2549,us=c2034ad8d159
we would like to make you an offer how does the role sound so far|au=6981123e5dbf,uk=fe60ddb09fb4,us=7ee134d814b5
what matters most to you in your next role|au=8d66b44c4893,uk=767b2b633b45,us=35656b10939e
if we meet your number is there anything else you need|au=820e2ad2a2a0,uk=44bec24e328e,us=39e0482f25da
morning quick stand-up what did you finish yesterday|au=607428c628f0,uk=20567c4bc2a7,us=63c277543d65
any blockers we should know about|au=00f3ad77de27,uk=041f539da60e,us=06c08534dd53
what is your plan for today|au=1646d5313f55,uk=18de1795c1eb,us=a73e635ccc6a
so the ending brilliant or a total cop-out|au=913eb0cc7ca8,uk=2f634498045e,us=8e09a8fddb81
do you think ambiguity is a strength or just lazy writing|au=9fe97cea3109,uk=a98854422e08,us=e25776dad729
would you recommend the film to a friend who hates slow movies|au=6c147ee3ae1b,uk=88a12ffe13b1,us=a99a7262f374
be honest did the game deserve game of the year|au=cf4f7792955a,uk=2995e80d9ca2,us=b322776510a0
what matters more to you story or gameplay|au=689da1afda45,uk=abbf1b7b7376,us=c27d2bead0e5
would you pay full price for a six-hour game|au=c96634f1ed04,uk=028783d7de5f,us=02c36793b0dc
do you think ai will make language learning easier or lazier|au=7925cf07b70b,uk=7ffda108ac62,us=78d9e727eb90
would you rather learn from a patient machine or an impatient human|au=a283acb91c93,uk=a2e12059240c,us=97d12d0d9d1b
what is one old-fashioned learning habit you still keep|au=a14af7a2f18d,uk=7c9851246218,us=4c6a7efbdaa4
they are making a film of your favourite book excited or worried|au=29966b1aa522,uk=15532db68467,us=5670db44e185
what would you keep from the book no matter what|au=fbe84c8c20a5,uk=dbe8ee7d4784,us=bf36b96a6dfd
do you judge a film differently when you have read the book|au=c33294e441ec,uk=6bb841e48006,us=ebbc55a9089a
be honest is ai art actually art or just very fancy copying|au=76d2c1b541fa,uk=76bd86587968,us=3891b525fcb9
does it threaten your work as an illustrator|au=cddc563f8179,uk=9d7b70602f38,us=e96077d9ec4a
would you ever use it in your own process|au=bb354aedb6d5,uk=a44c9f635d0f,us=fa3717250f32
excuse me i ordered a hot chocolate not an iced coffee could you check|au=aff3b163523e,uk=d9e68014b31f,us=7846bbdf6fbd
the coffee is already made but the hot chocolate will take four minutes is that okay|au=0342679147c9,uk=7ff94f69de40,us=7c9f8749cdfe
i have refunded the coffee and here is your hot chocolate again i am sorry|au=37c2ae1ac296,uk=5ddc31eed52a,us=bb825b315e52
this is the second delay frankly i am losing confidence in your team|au=03d3659fb96d,uk=c897ac1df568,us=225048a7a01a
why should i believe the new date will be different|au=f5df1e343114,uk=c6e214e9176e,us=5a612f73c87b
if next friday slips what happens|au=36e994a84b5d,uk=e1aa9a509761,us=d6215e24a4b4
the wi-fi is down and the demo starts in ten minutes what is our plan|au=10b78df9f2eb,uk=f36163c32d29,us=a784e812b6f6
if the hotspot fails on stage what do we say to the audience|au=a87bcad0514e,uk=26f5c9bcd106,us=cac7fd1d86c3
good after the demo what is the one thing we must fix first|au=ca290740fc18,uk=2a684620c86d,us=120f3de39847
i am sorry but i cannot find your reservation we are fully booked|au=9c760ea288ee,uk=9a6b5794bce8,us=adafa6bec11f
i see a table under a similar name but it was cancelled this morning|au=c862ac214809,uk=2c6c8249ff29,us=9883df21ed8d
i can seat you at the bar in twenty minutes or move you to our sister restaurant|au=ead6daa32a04,uk=15ca7425554b,us=1930b0eeebd8
we promised the client the release would ship on friday nobody has told them it is not ready|au=85bdb392d2ee,uk=e7dc11b76a04,us=7b326e48907b
how do we tell them without losing the account|au=5f517944ff67,uk=5bc136979cae,us=5b9ea58ad1dc
what do we do for the team that has been working weekends|au=c8c318810058,uk=431d91f44f01,us=6958380275fe
`;

const VOICE_DIR = '/sounds/echo-voyager/voice';

const ACCENTS: Record<string, VoiceAccent> = { us: 'US', uk: 'UK', au: 'AU' };

let index: Map<string, Partial<Record<VoiceAccent, string>>> | null = null;

function buildIndex(): Map<string, Partial<Record<VoiceAccent, string>>> {
  const map = new Map<string, Partial<Record<VoiceAccent, string>>>();
  for (const row of AUDIO_INDEX.split('\n')) {
    const line = row.trim();
    if (!line) continue;
    const [key, clips] = line.split('|');
    if (!key || !clips) continue;
    const entry: Partial<Record<VoiceAccent, string>> = {};
    for (const pair of clips.split(',')) {
      const [code, hash] = pair.split('=');
      const accent = ACCENTS[code];
      if (accent && hash) entry[accent] = `${VOICE_DIR}/${hash}.ogg`;
    }
    map.set(key, entry);
  }
  return map;
}

/** URL of the narrated clip for a line, or null when only TTS is available. */
export function getSampleAudio(text: string, accent: VoiceAccent): string | null {
  const key = stripPunctuation(text);
  if (!key) return null;
  if (!index) index = buildIndex();
  return index.get(key)?.[accent] ?? null;
}

export function sampleAudioCount(): number {
  if (!index) index = buildIndex();
  return index.size;
}
