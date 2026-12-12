import type {
  DialogueBranch,
  DialogueEpisode,
  DialogueScenario,
  DialogueTurn,
} from '../engine/types';
import { EXTRA_DIALOGUE_EPISODES } from './dialogues-extra';

type BranchTone = DialogueBranch['tone'] | 'honest' | 'modest';

function branch(
  rawTone: BranchTone,
  text: string,
  translation: string,
  mission: string,
  keywords: string[],
  reply: string,
  replyTranslation: string,
  trust = 1,
): DialogueBranch {
  const tone: DialogueBranch['tone'] =
    rawTone === 'honest' ? 'direct' : rawTone === 'modest' ? 'friendly' : rawTone;
  return { id: `${tone}-${text.slice(0, 24)}`, tone, text, translation, mission, keywords, reply, replyTranslation, trust };
}

function turn(npc: string, npcTranslation: string, ...branches: DialogueBranch[]): DialogueTurn {
  return { npc, npcTranslation, branches };
}

/** Append the follow-up episodes that live in `dialogues-extra.ts`. */
function withExtra(base: DialogueEpisode[], scenarioId: string): DialogueEpisode[] {
  return [...base, ...EXTRA_DIALOGUE_EPISODES.filter((episode) => episode.scenarioId === scenarioId)];
}

function episode(
  scenarioId: string,
  id: string,
  title: string,
  level: DialogueEpisode['level'],
  cityId: string,
  setting: string,
  character: string,
  characterBio: string,
  turns: DialogueTurn[],
): DialogueEpisode {
  return { scenarioId, id, title, level, cityId, setting, character, characterBio, turns };
}

const cafeEpisodes: DialogueEpisode[] = [
  episode(
    'cafe',
    'cafe-first-coffee',
    'The First Flat White',
    'A2',
    'london',
    'A rainy Tuesday morning at the Midnight Sky cafe.',
    'Mira',
    'Mira runs the counter, remembers every regular, and always has a story about the city.',
    [
      turn(
        'Morning! What can I get started for you today?',
        'Chào buổi sáng! Hôm nay mình có thể chuẩn bị gì cho bạn?',
        branch('friendly', 'Could I get a flat white, please?', 'Cho mình một flat white nhé?', 'Order a flat white politely with “could I get”.', ['flat', 'white', 'could'], 'Lovely choice. One flat white coming up.', 'Lựa chọn tuyệt vời. Một flat white sắp xong.'),
        branch('direct', "I'll have a black coffee, thanks.", 'Mình lấy một cà phê đen, cảm ơn.', 'Order a black coffee and thank the barista.', ['black', 'coffee', 'thanks'], 'Simple and strong. I like your style.', 'Đơn giản và mạnh. Mình thích phong cách của bạn.'),
        branch('funny', 'Surprise me with something sweet!', 'Cho mình một món ngọt bất ngờ nhé!', 'Ask the barista to surprise you with something sweet.', ['surprise', 'sweet'], 'A little adventure before nine? I respect that.', 'Một chút phiêu lưu trước chín giờ? Mình nể bạn đấy.', 2),
      ),
      turn(
        'Sure. Would you like that to stay or to go?',
        'Được chứ. Bạn muốn dùng tại chỗ hay mang đi?',
        branch('friendly', "I'll stay, if there's a seat by the window.", 'Mình ngồi lại, nếu có chỗ cạnh cửa sổ.', 'Say you will stay and ask for a window seat.', ['stay', 'seat', 'window'], 'There is one right there. I will keep it for you.', 'Có một chỗ ngay kia. Mình sẽ giữ cho bạn.'),
        branch('direct', 'To go, please. I am running late.', 'Mang đi nhé. Mình đang trễ.', 'Ask for takeaway because you are late.', ['go', 'late'], 'No problem. I will make it extra quick.', 'Không sao. Mình sẽ làm thật nhanh.'),
      ),
      turn(
        "Great choice. That's four pounds fifty, please.",
        'Lựa chọn tuyệt vời. Tổng cộng bốn bảng năm mươi, nhé.',
        branch('friendly', 'Here you go. Keep the change.', 'Đây ạ. Giữ lại tiền thừa nhé.', 'Pay and leave the change as a tip.', ['here', 'keep', 'change'], 'Thank you! Enjoy the rain from the good seat.', 'Cảm ơn bạn! Hãy tận hưởng cơn mưa từ chỗ ngồi đẹp nhé.'),
        branch('funny', 'Card okay? I spent all my coins on books.', 'Thẻ được không? Mình tiêu hết tiền xu vào sách rồi.', 'Pay by card and joke about spending coins on books.', ['card', 'coins', 'books'], 'Book people are my favourite kind of people.', 'Người mê sách là kiểu người mình thích nhất.', 2),
      ),
    ],
  ),
  episode(
    'cafe',
    'cafe-lost-rain',
    'Lost in the Rain',
    'A2',
    'dublin',
    'A warm corner table while rain blurs the window.',
    'Theo',
    'Theo is a regular who draws maps for a living and loves helping strangers find their way.',
    [
      turn(
        'You look a bit lost. Are you waiting for someone?',
        'Trông bạn hơi lạc đường. Bạn đang đợi ai à?',
        branch('friendly', 'Yes, a friend, but my phone just died.', 'Đúng rồi, một người bạn, nhưng điện thoại mình vừa hết pin.', 'Explain that your phone died while waiting for a friend.', ['phone', 'died', 'friend'], 'You can charge it behind the counter. They are very kind here.', 'Bạn có thể sạc ở quầy. Ở đây họ rất tốt.'),
        branch('direct', 'No, I am just hiding from the rain.', 'Không, mình chỉ trốn mưa thôi.', 'Say you are only hiding from the rain.', ['hiding', 'rain'], 'Then you found the right place. Irish rain never gives up.', 'Vậy là bạn tìm đúng chỗ rồi. Mưa Ireland chẳng bao giờ ngừng.', 2),
      ),
      turn(
        'Would you like some recommendations while you wait?',
        'Bạn có muốn mình gợi ý vài thứ trong lúc chờ không?',
        branch('friendly', "That would be lovely. What's good here?", 'Hay quá. Ở đây có gì ngon?', 'Accept the offer and ask what is good here.', ['lovely', 'good'], 'The cinnamon bun is warm, and the hot chocolate is dangerously good.', 'Bánh cuộn quế đang nóng, còn sô-cô-la nóng thì ngon đến mức nguy hiểm.'),
        branch('direct', "I'm okay for now, thanks. I'll just wait.", 'Hiện tại mình ổn, cảm ơn. Mình chỉ đợi thôi.', 'Politely decline the recommendations.', ['okay', 'wait', 'thanks'], 'Of course. Give me a wave if that changes.', 'Tất nhiên. Vẫy tay gọi mình nếu bạn đổi ý nhé.'),
      ),
      turn(
        'By the way, where are you visiting from?',
        'Nhân tiện, bạn đến từ đâu vậy?',
        branch('friendly', "I'm from Vietnam. This is my first time in Dublin.", 'Mình đến từ Việt Nam. Đây là lần đầu mình đến Dublin.', 'Say where you are from and that it is your first visit.', ['vietnam', 'first', 'dublin'], 'Welcome! You picked the perfect weather to stay indoors.', 'Chào mừng! Bạn chọn thời tiết hoàn hảo để ở trong nhà đấy.'),
        branch('funny', "Vietnam. I brought the sunshine, but it got lost at the airport.", 'Việt Nam. Mình mang nắng theo, nhưng nó bị thất lạc ở sân bay rồi.', 'Say you are from Vietnam and joke about losing the sunshine.', ['vietnam', 'sunshine', 'airport'], 'It happens. We keep our sunshine in the whiskey instead.', 'Chuyện thường thôi. Ở đây tụi mình giữ nắng trong rượu whiskey.', 2),
      ),
    ],
  ),
  episode(
    'cafe',
    'cafe-new-neighbour',
    'The New Neighbour',
    'A2',
    'london',
    'A quiet Sunday morning, two cups steaming on the table.',
    'Aisha',
    'Aisha just moved into 4B. She is an illustrator looking for a quiet place to draw.',
    [
      turn(
        "Hi! I think we're neighbours. I just moved into 4B.",
        'Chào bạn! Mình nghĩ chúng ta là hàng xóm. Mình vừa chuyển đến 4B.',
        branch('friendly', 'Oh, welcome! I am in 4A. How are you settling in?', 'Ồ, chào mừng! Mình ở 4A. Bạn ổn định được chưa?', 'Welcome the neighbour and ask how she is settling in.', ['welcome', 'settling', 'how'], 'Slowly but happily. The stairs are my new gym.', 'Chậm nhưng vui. Cầu thang là phòng gym mới của mình.'),
        branch('direct', 'Nice to meet you. Do you need help with anything?', 'Rất vui được gặp bạn. Bạn có cần giúp gì không?', 'Introduce yourself and offer help.', ['nice', 'help', 'need'], 'Actually, yes — do you know where to buy good coffee beans?', 'Thật ra có đấy — bạn biết chỗ mua hạt cà phê ngon không?', 2),
      ),
      turn(
        'Have you lived in this building long?',
        'Bạn sống ở tòa nhà này lâu chưa?',
        branch('friendly', 'About two years. The people here are really friendly.', 'Khoảng hai năm. Mọi người ở đây rất thân thiện.', 'Say how long you have lived here and describe the neighbours.', ['two', 'years', 'friendly'], 'That is good to know. I was a bit nervous about moving.', 'Vậy thì tốt quá. Mình hơi lo lắng khi chuyển đến.'),
        branch('funny', 'Long enough to know the lift is always broken on Mondays.', 'Đủ lâu để biết thang máy luôn hỏng vào thứ Hai.', 'Make a joke about the lift being broken on Mondays.', ['lift', 'broken', 'monday'], 'So it is not a Monday problem. It is a lifestyle.', 'Vậy không phải vấn đề thứ Hai. Nó là lối sống rồi.', 2),
      ),
      turn(
        'Would you like to grab a coffee together sometime?',
        'Có lúc nào bạn muốn cùng đi uống cà phê không?',
        branch('friendly', "I'd love to. How about Saturday morning?", 'Mình rất muốn. Thứ Bảy sáng nhé?', 'Accept and suggest Saturday morning.', ['love', 'saturday', 'morning'], 'Saturday it is. I know a tiny place with amazing cinnamon rolls.', 'Chốt thứ Bảy. Mình biết một quán nhỏ có bánh cuộn quế tuyệt vời.'),
        branch('direct', 'Maybe next week. This weekend is a bit busy.', 'Có lẽ tuần sau. Cuối tuần này hơi bận.', 'Politely postpone to next week.', ['next', 'week', 'busy'], 'No worries. I will knock on 4A when I see you around.', 'Không sao. Mình sẽ gõ cửa 4A khi gặp bạn quanh đây.'),
      ),
    ],
  ),
  episode(
    'cafe',
    'cafe-rain-check',
    'The Rain Check',
    'A2',
    'london',
    'Another wet afternoon at the Midnight Sky cafe, window seats full.',
    'Mira',
    'Mira keeps a spare umbrella behind the counter for regulars who forget theirs.',
    [
      turn(
        'Back again? The rain really seems to follow you.',
        'Lại là bạn à? Cơn mưa có vẻ thực sự đi theo bạn.',
        branch('friendly', 'It does! I came back for another flat white.', 'Đúng vậy! Mình quay lại để uống thêm một flat white.', 'Say the rain brought you back and order another flat white.', ['rain', 'back', 'flat'], 'Good answer. Same seat by the window?', 'Câu trả lời hay đấy. Vẫn chỗ cạnh cửa sổ chứ?'),
        branch('direct', 'I forgot my umbrella. Do you have one I can borrow?', 'Mình quên ô rồi. Bạn có cái nào cho mình mượn không?', 'Explain that you forgot your umbrella and ask to borrow one.', ['forgot', 'umbrella', 'borrow'], 'There is a spare one by the door. Bring it back whenever.', 'Có một cái dự phòng cạnh cửa. Bao giờ trả lại cũng được.', 2),
      ),
      turn(
        'Are you meeting someone, or is this a quiet solo visit?',
        'Bạn đang gặp ai hay chỉ ghé một mình cho yên tĩnh?',
        branch('friendly', 'A friend from work is joining me. We are trying the new bakery.', 'Một người bạn ở chỗ làm sẽ đến. Tụi mình định thử tiệm bánh mới.', 'Say a work friend is joining and mention the new bakery.', ['friend', 'work', 'bakery'], 'Then you need two cinnamon buns. They just came out of the oven.', 'Vậy bạn cần hai cái bánh cuộn quế. Chúng vừa ra lò đấy.'),
        branch('funny', 'Just me and my laptop. We are very romantic.', 'Chỉ có mình và laptop. Tụi mình rất lãng mạn.', 'Joke that you and your laptop are on a romantic date.', ['laptop', 'romantic'], 'The laptop never complains about the music. Smart choice.', 'Laptop chẳng bao giờ phàn nàn về nhạc. Lựa chọn khôn ngoan.', 2),
      ),
      turn(
        'Tell your friend the cinnamon buns are fresh today.',
        'Nói với bạn của bạn là bánh cuộn quế hôm nay mới ra lò nhé.',
        branch('friendly', 'I will. Thanks for remembering my order, by the way.', 'Mình sẽ nói. Cảm ơn vì đã nhớ món của mình nhé.', 'Promise to tell your friend and thank Mira for remembering your order.', ['tell', 'remember', 'order'], 'Regulars are easy to remember. Especially the polite ones.', 'Khách quen thì dễ nhớ mà. Nhất là người lịch sự.'),
        branch('direct', 'Perfect. How much do I owe you for the coffee?', 'Tuyệt. Mình nợ bạn bao nhiêu tiền cà phê?', 'Ask how much you owe for the coffee.', ['much', 'owe', 'coffee'], 'Four fifty, and the umbrella is free.', 'Bốn bảng năm mươi, còn ô thì miễn phí.'),
      ),
    ],
  ),
];

const travelEpisodes: DialogueEpisode[] = [
  episode(
    'travel',
    'travel-checkin',
    'Check-in Surprise',
    'A2',
    'sydney',
    'Sydney Airport, a bright morning before a long flight.',
    'Nolan',
    'Nolan works the check-in desk and can solve almost any baggage problem with a smile.',
    [
      turn(
        'Good morning! Passport and booking reference, please.',
        'Chào buổi sáng! Vui lòng cho mình hộ chiếu và mã đặt chỗ.',
        branch('friendly', 'Here you go. I am flying to Auckland today.', 'Đây ạ. Hôm nay mình bay đến Auckland.', 'Hand over your documents and say where you are flying.', ['here', 'flying', 'auckland'], 'Perfect. One bag to check in today?', 'Hoàn hảo. Hôm nay bạn có một túi ký gửi phải không?'),
        branch('direct', 'Here is my passport. Do you need the reference too?', 'Đây là hộ chiếu. Bạn có cần mã đặt chỗ nữa không?', 'Give your passport and ask if the booking reference is needed.', ['passport', 'reference', 'need'], 'Yes, please. It should be in your confirmation email.', 'Vâng, làm ơn. Nó nằm trong email xác nhận của bạn.'),
      ),
      turn(
        'Your bag is two kilos over. Would you like to pay the fee or repack?',
        'Túi của bạn vượt hai ký. Bạn muốn trả phí hay đóng lại hành lý?',
        branch('friendly', 'I will repack. Is there a table nearby?', 'Mình sẽ đóng lại. Có bàn nào gần đây không?', 'Choose to repack and ask for a table.', ['repack', 'table'], 'Right behind you. Take your time — the flight is slightly delayed.', 'Ngay phía sau bạn. Cứ từ từ — chuyến bay bị hoãn một chút.'),
        branch('direct', 'How much is the fee? I may just pay it.', 'Phí là bao nhiêu? Có lẽ mình trả luôn.', 'Ask the fee and say you may pay it.', ['much', 'fee', 'pay'], 'Forty dollars. I can take card if that is easier.', 'Bốn mươi đô. Mình có thể nhận thẻ nếu tiện hơn.'),
      ),
      turn(
        'All set. Your gate is 32B, boarding at ten forty.',
        'Xong rồi. Cổng của bạn là 32B, bắt đầu lên máy bay lúc mười giờ bốn mươi.',
        branch('friendly', 'Thank you so much. Is there a good coffee place near the gate?', 'Cảm ơn nhiều. Có quán cà phê ngon gần cổng không?', 'Thank the agent and ask for a coffee place near the gate.', ['thank', 'coffee', 'gate'], 'There is a small one by gate 28. Their flat white is excellent.', 'Có một quán nhỏ cạnh cổng 28. Flat white ở đó xuất sắc.'),
        branch('direct', 'Got it. How long is the walk to gate 32B?', 'Hiểu rồi. Đi bộ đến cổng 32B mất bao lâu?', 'Confirm the gate and ask how long the walk takes.', ['walk', 'long', 'gate'], 'About eight minutes. You have plenty of time.', 'Khoảng tám phút. Bạn còn nhiều thời gian.'),
      ),
    ],
  ),
  episode(
    'travel',
    'travel-missed',
    'Missed Connection',
    'B1',
    'singapore',
    'Changi Airport transfer desk, ten minutes after the gate closed.',
    'Priya',
    'Priya is a calm transfer agent who has heard every travel disaster twice.',
    [
      turn(
        'How can I help you today? You look like you have had a long journey.',
        'Mình có thể giúp gì cho bạn? Trông bạn như vừa trải qua một hành trình dài.',
        branch('friendly', 'I missed my connection to Hanoi. What are my options?', 'Mình lỡ chuyến nối tiếp đến Hà Nội. Mình có những lựa chọn nào?', 'Explain the missed connection and ask for options.', ['missed', 'connection', 'options'], 'Let me look. There is one at six tomorrow morning.', 'Để mình xem. Có một chuyến lúc sáu giờ sáng mai.'),
        branch('direct', 'My first flight was delayed. I need the next flight.', 'Chuyến đầu bị hoãn. Mình cần chuyến tiếp theo.', 'Say the first flight was delayed and request the next flight.', ['delayed', 'next', 'flight'], 'I can put you on standby for the nine o’clock flight tonight.', 'Mình có thể đưa bạn vào danh sách chờ cho chuyến chín giờ tối nay.'),
      ),
      turn(
        'The next confirmed seat is tomorrow morning. Would standby work for you?',
        'Ghế xác nhận tiếp theo là sáng mai. Bạn có muốn chờ dự phòng không?',
        branch('friendly', 'Standby sounds good. Could you also help with a hotel?', 'Chờ dự phòng nghe ổn. Bạn có thể giúp mình tìm khách sạn không?', 'Accept standby and ask for hotel help.', ['standby', 'hotel', 'help'], 'Of course. The airport hotel has a discount for disrupted passengers.', 'Tất nhiên. Khách sạn sân bay có giảm giá cho hành khách bị gián đoạn.'),
        branch('direct', 'I would rather take the confirmed flight tomorrow.', 'Mình muốn chuyến xác nhận ngày mai hơn.', 'Choose the confirmed flight tomorrow.', ['rather', 'confirmed', 'tomorrow'], 'Wise choice. I will print the new boarding pass now.', 'Lựa chọn khôn ngoan. Mình sẽ in thẻ lên máy bay mới ngay.'),
      ),
      turn(
        'One more thing — do you have checked luggage?',
        'Một điều nữa — bạn có hành lý ký gửi không?',
        branch('friendly', 'Yes, a blue suitcase. Will it follow me automatically?', 'Có, một vali xanh. Nó có tự động theo mình không?', 'Confirm your checked bag and ask if it will be transferred.', ['suitcase', 'automatically', 'bag'], 'It should. I will tag it to your new flight right now.', 'Đúng vậy. Mình sẽ gắn thẻ cho chuyến mới của bạn ngay.'),
        branch('direct', "It's already checked. I don't want to collect it.", 'Nó đã được ký gửi rồi. Mình không muốn phải lấy lại.', 'Say the bag is checked and you do not want to collect it.', ['checked', 'collect', 'want'], 'Understood. I will make sure it is transferred.', 'Đã hiểu. Mình sẽ đảm bảo nó được chuyển tiếp.'),
      ),
    ],
  ),
  episode(
    'travel',
    'travel-hotel',
    'Room with a View',
    'B1',
    'singapore',
    'A glass hotel lobby overlooking the bay at dusk.',
    'June',
    'June is a hotel receptionist who upgrades guests when their attitude is as bright as the view.',
    [
      turn(
        'Welcome to the Skyline Hotel. Do you have a reservation with us?',
        'Chào mừng đến Skyline Hotel. Bạn có đặt phòng trước không?',
        branch('friendly', 'Yes, under Nguyen. I booked a double room for two nights.', 'Có, tên Nguyen. Mình đặt phòng đôi hai đêm.', 'Confirm a reservation for two nights under your name.', ['yes', 'double', 'nights'], 'Found it. You are on the twelfth floor with a city view.', 'Thấy rồi. Bạn ở tầng mười hai với view thành phố.'),
        branch('direct', 'I have a booking. Can I check in early?', 'Mình có đặt phòng. Mình nhận phòng sớm được không?', 'Say you have a booking and ask to check in early.', ['booking', 'early', 'check'], 'Let me see if your room is ready. It usually is around this time.', 'Để mình xem phòng đã sẵn sàng chưa. Thường thì tầm này là được.'),
      ),
      turn(
        'The city-view room is ready. There is also a bay-view room for a small upgrade fee.',
        'Phòng view thành phố đã sẵn sàng. Còn một phòng view vịnh với phí nâng cấp nhỏ.',
        branch('friendly', "I'd love the bay view. How much is the upgrade?", 'Mình rất thích view vịnh. Phí nâng cấp bao nhiêu?', 'Ask about the bay-view upgrade and its price.', ['bay', 'upgrade', 'much'], 'Thirty dollars a night, and breakfast is included.', 'Ba mươi đô một đêm, đã gồm bữa sáng.'),
        branch('funny', 'Does the bay view come with a seagull alarm clock?', 'View vịnh có kèm đồng hồ báo thức mòng biển không?', 'Joke about seagulls while considering the upgrade.', ['seagull', 'alarm', 'view'], 'Only at sunrise, and the reviews are mixed.', 'Chỉ vào lúc bình minh, và đánh giá thì trái chiều.', 2),
      ),
      turn(
        'Breakfast is on level three from six to ten. Anything else I can help with?',
        'Bữa sáng ở tầng ba từ sáu đến mười giờ. Mình có thể giúp gì thêm không?',
        branch('friendly', 'Could you recommend a good place for dinner nearby?', 'Bạn có thể gợi ý chỗ ăn tối ngon gần đây không?', 'Ask for a dinner recommendation nearby.', ['recommend', 'dinner', 'nearby'], 'There is a hawker centre two streets away. Try the satay.', 'Có một trung tâm ẩm thực cách hai con phố. Thử satay nhé.'),
        branch('direct', 'What time is checkout, and can I leave my bags after?', 'Mấy giờ trả phòng, và mình có thể gửi hành lý sau đó không?', 'Ask checkout time and whether bags can be stored.', ['checkout', 'bags', 'time'], 'Checkout is noon, and we can store your bags all day.', 'Trả phòng lúc trưa, và chúng mình có thể giữ hành lý cả ngày.'),
      ),
    ],
  ),
  episode(
    'travel',
    'travel-overbooked',
    'The Overbooked Flight',
    'B1',
    'sydney',
    'The gate area is crowded, and the departure board has just turned red.',
    'Nolan',
    'Nolan moved from check-in to the gate desk and still solves problems with a smile.',
    [
      turn(
        'I am sorry — your flight is overbooked. Would you take a later one?',
        'Mình xin lỗi — chuyến bay của bạn bị quá số ghế. Bạn có thể đi chuyến muộn hơn không?',
        branch('friendly', 'That depends. What time would the later flight leave?', 'Còn tùy. Chuyến muộn hơn sẽ khởi hành lúc mấy giờ?', 'Ask what time the later flight would leave.', ['depends', 'later', 'leave'], 'There is one at two, and I can hold a seat for you now.', 'Có một chuyến lúc hai giờ, và mình có thể giữ ghế cho bạn ngay.'),
        branch('direct', 'I have a meeting tonight. Can you book me on another airline?', 'Mình có cuộc họp tối nay. Bạn có thể đặt mình sang hãng khác không?', 'Explain your evening meeting and ask for another airline.', ['meeting', 'another', 'airline'], 'Let me check. There is a partner flight at noon with one seat left.', 'Để mình kiểm tra. Có chuyến liên danh lúc trưa còn một ghế.'),
      ),
      turn(
        'I can offer the two o’clock flight, or a voucher and an airport hotel.',
        'Mình có thể đề nghị chuyến hai giờ, hoặc voucher và khách sạn sân bay.',
        branch('friendly', 'I will take the two o’clock flight, if it is confirmed.', 'Mình sẽ lấy chuyến hai giờ, nếu đã xác nhận.', 'Choose the two o’clock flight if it is confirmed.', ['two', 'flight', 'confirmed'], 'It is confirmed. I have printed your new boarding pass.', 'Đã xác nhận. Mình đã in thẻ lên máy bay mới cho bạn.'),
        branch('funny', 'A hotel sounds tempting, but my meeting does not.', 'Khách sạn nghe hấp dẫn đấy, nhưng cuộc họp của mình thì không.', 'Joke that the hotel is tempting but your meeting is not.', ['hotel', 'tempting', 'meeting'], 'The meeting always wins. Two o’clock it is.', 'Cuộc họp luôn thắng. Vậy là chuyến hai giờ.', 2),
      ),
      turn(
        'I have also added a meal voucher for the wait.',
        'Mình cũng đã thêm một voucher ăn uống cho thời gian chờ.',
        branch('friendly', 'That is very kind. Thank you for sorting it out.', 'Bạn tốt quá. Cảm ơn vì đã sắp xếp ổn thỏa.', 'Thank the agent for solving the problem kindly.', ['kind', 'thank', 'sorting'], 'It is the least I can do. Enjoy the lounge upstairs.', 'Đó là điều tối thiểu mình có thể làm. Hãy tận hưởng phòng chờ trên lầu.'),
        branch('direct', 'Great. Which gate should I go to?', 'Tốt. Mình nên đến cổng nào?', 'Ask which gate to go to.', ['great', 'gate', 'go'], 'Gate 18, boarding at one forty. The lounge is next to it.', 'Cổng 18, lên máy bay lúc một giờ bốn mươi. Phòng chờ ở ngay cạnh.'),
      ),
    ],
  ),
];

const smallTalkEpisodes: DialogueEpisode[] = [
  episode(
    'small-talk',
    'small-talk-weekend',
    'Weekend Plans',
    'B1',
    'new-york',
    'A rooftop party in Brooklyn, string lights and city noise.',
    'Marcus',
    'Marcus is a social photographer who turns strangers into friends in under a minute.',
    [
      turn(
        'Hey! You are the friend of a friend, right? I am Marcus. What do you do on weekends?',
        'Này! Bạn là bạn của bạn đúng không? Mình là Marcus. Cuối tuần bạn thường làm gì?',
        branch('friendly', 'I usually explore new cafes and take long walks.', 'Mình thường khám phá quán cà phê mới và đi bộ dài.', 'Share a relaxed weekend routine.', ['cafes', 'walks', 'usually'], 'That is my kind of weekend. Which cafe is your favourite?', 'Đúng kiểu cuối tuần mình thích. Quán cà phê yêu thích của bạn là gì?'),
        branch('funny', 'Mostly I recover from the week like a phone on five percent.', 'Chủ yếu mình hồi phục sau tuần làm việc như điện thoại còn năm phần trăm pin.', 'Make a light joke about recovering from the week.', ['recover', 'week', 'phone'], 'Same energy. I am charging at this party right now.', 'Cùng năng lượng. Mình đang sạc pin ở bữa tiệc này.', 2),
      ),
      turn(
        'I am thinking about a hiking trip on Saturday. Ever been upstate?',
        'Mình đang tính đi bộ đường dài thứ Bảy. Bạn từng lên vùng phía bắc chưa?',
        branch('friendly', 'Not yet, but I would love to try. How hard is the trail?', 'Chưa, nhưng mình rất muốn thử. Cung đường khó không?', 'Express interest and ask about trail difficulty.', ['love', 'try', 'trail'], 'It is beginner-friendly. We can take it slow and stop for coffee.', 'Phù hợp người mới. Chúng ta có thể đi chậm và dừng uống cà phê.'),
        branch('direct', 'I prefer something less energetic — maybe a museum?', 'Mình thích thứ nhẹ nhàng hơn — bảo tàng chẳng hạn?', 'Suggest a calmer alternative like a museum.', ['prefer', 'museum', 'maybe'], 'Fair enough. There is a photography show I have wanted to see.', 'Hợp lý. Có một triển lãm nhiếp ảnh mình muốn xem.'),
      ),
      turn(
        'Well, should we swap numbers and figure it out later?',
        'Vậy mình đổi số rồi tính sau nhé?',
        branch('friendly', 'Sure, that sounds fun. I will text you tomorrow.', 'Được, nghe vui đấy. Mai mình nhắn bạn.', 'Agree to swap numbers and say you will text.', ['sure', 'text', 'tomorrow'], 'Perfect. I will send you the photo from tonight too.', 'Tuyệt. Mình sẽ gửi ảnh tối nay luôn.'),
        branch('direct', 'Actually, can we keep it smaller? Just coffee this week.', 'Thật ra mình có thể giữ nhỏ hơn không? Chỉ cà phê tuần này thôi.', 'Keep the plan small and propose coffee this week.', ['smaller', 'coffee', 'week'], 'Yes, small plans are easier to keep. Friday?', 'Đúng, kế hoạch nhỏ dễ thực hiện hơn. Thứ Sáu nhé?'),
      ),
    ],
  ),
  episode(
    'small-talk',
    'small-talk-concert',
    'The Concert Invite',
    'B1',
    'new-york',
    'A record shop listening bar with one empty sofa.',
    'Lena',
    'Lena works at the record shop and believes every good song deserves a second listen.',
    [
      turn(
        'We have a live jazz night on Friday. You should come — unless you hate good music.',
        'Thứ Sáu tụi mình có đêm nhạc jazz live. Bạn nên đến — trừ khi bạn ghét nhạc hay.',
        branch('friendly', "That sounds amazing. What time does it start?", 'Nghe tuyệt quá. Mấy giờ bắt đầu?', 'Accept the invite and ask what time it starts.', ['amazing', 'time', 'start'], 'Eight, but come at seven for the good seats.', 'Tám giờ, nhưng đến lúc bảy để có chỗ tốt.'),
        branch('direct', 'I might be busy. Let me check my schedule tonight.', 'Có thể mình bận. Để tối nay mình kiểm tra lịch.', 'Hedge politely and say you will check your schedule.', ['busy', 'check', 'schedule'], 'No pressure. If you make it, the first drink is on me.', 'Không áp lực. Nếu đến, đồ uống đầu mình mời.'),
      ),
      turn(
        'Do you play anything yourself, or are you strictly a listener?',
        'Bạn có chơi nhạc cụ gì không, hay chỉ nghe nhạc thôi?',
        branch('honest', 'I played guitar as a teenager, but I stopped for years.', 'Mình từng chơi guitar hồi thiếu niên, nhưng bỏ nhiều năm rồi.', 'Admit that you used to play guitar and stopped.', ['played', 'guitar', 'stopped'], 'You should pick it up again. It comes back faster than you think.', 'Bạn nên chơi lại đi. Nó quay lại nhanh hơn bạn tưởng.'),
        branch('funny', 'I play the air guitar with real commitment.', 'Mình chơi air guitar rất nghiêm túc.', 'Joke that you play air guitar seriously.', ['air', 'guitar', 'commitment'], 'That is the most important instrument in the band.', 'Đó là nhạc cụ quan trọng nhất trong ban nhạc.', 2),
      ),
      turn(
        'Actually, I have a spare ticket. Want it?',
        'Thật ra mình có một vé dư. Bạn muốn không?',
        branch('friendly', "I'd love that. Let me pay you back.", 'Mình rất muốn. Để mình trả lại tiền nhé.', 'Accept and offer to pay for the ticket.', ['love', 'pay', 'ticket'], 'How about you buy the coffee and we call it even?', 'Hay là bạn mua cà phê và mình xem như huề nhé?'),
        branch('direct', 'That is kind, but I cannot accept a free ticket.', 'Bạn tốt quá, nhưng mình không thể nhận vé miễn phí.', 'Politely refuse a free ticket.', ['cannot', 'free', 'ticket'], 'Then buy me one drink and it is not free anymore.', 'Vậy mua cho mình một ly và nó không còn miễn phí nữa.'),
      ),
    ],
  ),
  episode(
    'small-talk',
    'small-talk-compliment',
    'An Honest Compliment',
    'B1',
    'toronto',
    'A shared co-working table on a snowy afternoon.',
    'Sam',
    'Sam is a product designer from Toronto who gives compliments like tiny gifts.',
    [
      turn(
        'I saw your presentation earlier. Your slides were really clear. How long did they take?',
        'Mình thấy bài trình bày của bạn lúc trước. Slide rất rõ ràng. Bạn làm mất bao lâu?',
        branch('friendly', 'Thanks! About three days, mostly rewriting the story.', 'Cảm ơn! Khoảng ba ngày, chủ yếu là viết lại phần kể chuyện.', 'Accept the compliment and explain the work behind it.', ['thanks', 'days', 'story'], 'It shows. The story was the strongest part.', 'Thấy rõ đấy. Phần kể chuyện là mạnh nhất.'),
        branch('modest', 'Honestly, it took longer than I expected. I kept changing the opening.', 'Thành thật mà nói, mất lâu hơn mình tưởng. Mình cứ đổi phần mở đầu.', 'Be modest and admit you kept changing the opening.', ['longer', 'expected', 'opening'], 'That is usually a good sign. The opening is the hardest slide.', 'Đó thường là dấu hiệu tốt. Slide mở đầu là khó nhất.'),
      ),
      turn(
        'Would you like a second pair of eyes on the next version?',
        'Bạn có muốn mình xem thêm bản tiếp theo không?',
        branch('friendly', "That would be helpful. I'm presenting to the client on Thursday.", 'Vậy thì hữu ích lắm. Mình trình bày với khách vào thứ Năm.', 'Accept feedback and mention your Thursday client presentation.', ['helpful', 'thursday', 'client'], 'Send it by Tuesday and I will leave notes.', 'Gửi trước thứ Ba và mình sẽ ghi chú.'),
        branch('direct', 'Maybe just the first three slides. The rest is still messy.', 'Có lẽ chỉ ba slide đầu thôi. Phần còn lại vẫn còn lộn xộn.', 'Ask for feedback on only the first three slides.', ['first', 'slides', 'messy'], 'Smart. Fix the beginning before polishing the ending.', 'Khôn đấy. Sửa phần đầu trước khi trau chuốt phần kết.'),
      ),
      turn(
        'By the way, where did you learn to structure a story like that?',
        'Nhân tiện, bạn học cách xây dựng câu chuyện như vậy ở đâu?',
        branch('friendly', 'Mostly from watching great talks and copying the rhythm.', 'Chủ yếu từ xem các bài nói hay và bắt chước nhịp điệu.', 'Explain that you learned by watching talks and copying rhythm.', ['talks', 'rhythm', 'watching'], 'That is exactly how it works. Steal the structure, keep your voice.', 'Đúng là như vậy. Học cấu trúc, giữ giọng riêng.'),
        branch('funny', 'From a lot of bad presentations. I learned what not to do.', 'Từ rất nhiều bài trình bày dở. Mình học những gì không nên làm.', 'Joke that you learned from bad presentations.', ['bad', 'learned', 'not'], 'Honestly the fastest teacher. Painful but effective.', 'Thành thật mà nói đó là người thầy nhanh nhất. Đau nhưng hiệu quả.', 2),
      ),
    ],
  ),
  episode(
    'small-talk',
    'small-talk-housewarming',
    'The Housewarming',
    'B1',
    'toronto',
    'A warm apartment full of coats, plants and half-finished snacks.',
    'Nia',
    'Nia just moved in and is testing whether small talk can feel like a team sport.',
    [
      turn(
        'You made it! Come in. Have you met anyone here yet?',
        'Bạn đến rồi! Vào đi. Bạn đã gặp ai ở đây chưa?',
        branch('friendly', 'Not yet. I only know the host from work.', 'Chưa. Mình chỉ quen chủ nhà qua chỗ làm.', 'Admit you only know the host from work.', ['not', 'host', 'work'], 'Then let me introduce you. Most people here are surprisingly normal.', 'Vậy để mình giới thiệu. Hầu hết mọi người ở đây bình thường đến bất ngờ.'),
        branch('funny', 'I know the cat. We met at the door.', 'Mình quen con mèo. Tụi mình gặp nhau ở cửa.', 'Joke that you already met the cat at the door.', ['cat', 'met', 'door'], 'The cat is the real host. I just pay the rent.', 'Mèo mới là chủ thật. Mình chỉ trả tiền thuê thôi.', 2),
      ),
      turn(
        'What do you do when you are not at work?',
        'Bạn làm gì khi không đi làm?',
        branch('friendly', 'I take photos around the city. Mostly old buildings.', 'Mình chụp ảnh quanh thành phố. Chủ yếu là các tòa nhà cũ.', 'Share that you photograph old buildings around the city.', ['photos', 'city', 'buildings'], 'That is a great way to learn a city. Do you post them anywhere?', 'Đó là cách hay để hiểu thành phố. Bạn có đăng ở đâu không?'),
        branch('direct', 'I work in marketing, but I am trying to learn design.', 'Mình làm marketing, nhưng đang cố học thiết kế.', 'Say you work in marketing and are learning design.', ['marketing', 'learn', 'design'], 'A useful combination. Half the designers I know cannot explain anything.', 'Một sự kết hợp hữu ích. Nửa số designer mình biết chẳng giải thích được gì.'),
      ),
      turn(
        'There is a photo walk on Sunday — want to join?',
        'Có một buổi đi chụp ảnh vào Chủ nhật — bạn muốn tham gia không?',
        branch('friendly', 'I would love that. Should I bring my camera?', 'Mình rất muốn. Mình có nên mang máy ảnh không?', 'Accept the invite and ask whether to bring a camera.', ['love', 'bring', 'camera'], 'Definitely. Even a phone camera is fine — the light is the point.', 'Chắc chắn rồi. Điện thoại cũng được — ánh sáng mới là chính.'),
        branch('direct', 'Maybe. Send me the details and I will see.', 'Có lẽ. Gửi mình thông tin rồi mình xem.', 'Ask for the details before deciding.', ['maybe', 'details', 'see'], 'I will send the route tonight. No pressure either way.', 'Tối nay mình gửi lộ trình. Đi hay không đều không sao.'),
      ),
    ],
  ),
];

const workEpisodes: DialogueEpisode[] = [
  episode(
    'work',
    'work-intro',
    'The Intro Round',
    'B1',
    'san-francisco',
    'A video interview with a bright, slightly intimidating startup office behind the camera.',
    'Priya',
    'Priya is a hiring manager who cares more about clear thinking than perfect grammar.',
    [
      turn(
        'Thanks for joining. Could you introduce yourself and tell me what you are working on now?',
        'Cảm ơn bạn đã tham gia. Bạn có thể giới thiệu bản thân và cho mình biết bạn đang làm gì hiện tại không?',
        branch('friendly', "Sure. I'm a frontend developer, and I'm building a design system for a small fintech team.", 'Được. Mình là lập trình viên frontend, hiện đang xây dựng hệ thống thiết kế cho một nhóm fintech nhỏ.', 'Introduce your role and current project in two clear sentences.', ['frontend', 'building', 'team'], 'Nice. What part of that work gives you the most energy?', 'Hay đấy. Phần nào của công việc đó khiến bạn hào hứng nhất?'),
        branch('direct', 'I am a developer with three years of experience in React and TypeScript.', 'Mình là lập trình viên với ba năm kinh nghiệm React và TypeScript.', 'Give a concise role and experience summary.', ['developer', 'years', 'react'], 'Clear and direct. Which project are you proudest of?', 'Rõ ràng và trực tiếp. Dự án nào khiến bạn tự hào nhất?'),
      ),
      turn(
        'What part of that work gives you the most energy?',
        'Phần nào của công việc đó khiến bạn hào hứng nhất?',
        branch('friendly', 'I love turning a messy workflow into something simple people enjoy using.', 'Mình thích biến một quy trình lộn xộn thành thứ đơn giản mà mọi người thích dùng.', 'Explain what energises you about simplifying workflows.', ['love', 'simple', 'enjoy'], 'That is a strong answer. Can you give me a concrete example?', 'Câu trả lời mạnh đấy. Bạn có thể cho một ví dụ cụ thể không?'),
        branch('honest', 'Honestly, the debugging. Finding a tiny bug feels like solving a puzzle.', 'Thành thật mà nói, là gỡ lỗi. Tìm ra một lỗi nhỏ giống như giải đố.', 'Admit that debugging and puzzle-solving energise you.', ['debugging', 'bug', 'puzzle'], 'A puzzle solver. That is useful when requirements change fast.', 'Một người giải đố. Hữu ích khi yêu cầu thay đổi nhanh.'),
      ),
      turn(
        'Great. Do you have any questions for me before we wrap up?',
        'Tốt lắm. Bạn có câu hỏi nào cho mình trước khi kết thúc không?',
        branch('friendly', 'Yes — how does the team usually give feedback on design decisions?', 'Có — nhóm thường góp ý về quyết định thiết kế như thế nào?', 'Ask a thoughtful question about design feedback.', ['team', 'feedback', 'design'], 'We do short reviews twice a week. Feedback is direct but kind.', 'Tụi mình review ngắn hai lần một tuần. Góp ý trực tiếp nhưng tử tế.'),
        branch('direct', 'What would success look like in the first three months?', 'Thành công trong ba tháng đầu sẽ trông như thế nào?', 'Ask what success looks like in the first three months.', ['success', 'first', 'months'], 'Shipping one meaningful feature and earning the team’s trust.', 'Ra mắt một tính năng có ý nghĩa và giành được niềm tin của nhóm.'),
      ),
    ],
  ),
  episode(
    'work',
    'work-deepdive',
    'Project Deep-Dive',
    'B2',
    'san-francisco',
    'A quiet meeting room and a whiteboard full of arrows.',
    'Daniel',
    'Daniel is an engineering lead who asks “why” five times and expects honest answers.',
    [
      turn(
        'Walk me through the architecture of your last big project.',
        'Hãy trình bày kiến trúc dự án lớn gần nhất của bạn.',
        branch('friendly', 'Sure. We had a React frontend, a Node API, and a small event queue for background jobs.', 'Được. Tụi mình có frontend React, API Node và một hàng đợi sự kiện nhỏ cho tác vụ nền.', 'Describe the frontend, API and background job layer.', ['react', 'node', 'queue'], 'Why an event queue instead of direct calls?', 'Tại sao dùng hàng đợi sự kiện thay vì gọi trực tiếp?'),
        branch('honest', 'It started simple, but we had to split the monolith once traffic doubled.', 'Ban đầu đơn giản, nhưng phải tách monolith khi lưu lượng tăng gấp đôi.', 'Admit the architecture evolved after traffic doubled.', ['started', 'split', 'traffic'], 'Good. What would you do differently now?', 'Tốt. Bây giờ bạn sẽ làm khác gì?'),
      ),
      turn(
        'What was the hardest trade-off you had to make?',
        'Đánh đổi khó nhất bạn phải thực hiện là gì?',
        branch('friendly', 'We chose shipping speed over perfect test coverage, then paid it back later.', 'Tụi mình chọn tốc độ ra mắt thay vì độ phủ test hoàn hảo, rồi trả nợ sau.', 'Explain a speed-versus-testing trade-off and the later payback.', ['speed', 'coverage', 'later'], 'That is a mature answer. How did you keep quality visible?', 'Câu trả lời trưởng thành đấy. Bạn giữ chất lượng hiển thị thế nào?'),
        branch('direct', 'We delayed a feature to avoid a risky migration before launch.', 'Tụi mình hoãn một tính năng để tránh migration rủi ro trước khi ra mắt.', 'Describe delaying a feature to avoid a risky migration.', ['delayed', 'risky', 'launch'], 'Sometimes delay is the cheapest decision. Who pushed back?', 'Đôi khi hoãn là quyết định rẻ nhất. Ai phản đối?'),
      ),
      turn(
        'If we gave you ownership of a new service, how would you start?',
        'Nếu giao cho bạn một dịch vụ mới, bạn sẽ bắt đầu thế nào?',
        branch('friendly', 'I would map the users, define one clear success metric, then build the smallest useful version.', 'Mình sẽ lập bản đồ người dùng, định nghĩa một chỉ số thành công rõ ràng, rồi xây phiên bản hữu ích nhỏ nhất.', 'Describe your first steps: users, metric, smallest useful version.', ['users', 'metric', 'smallest'], 'That is exactly the instinct we want.', 'Đó chính xác là bản năng tụi mình muốn.'),
        branch('direct', 'First I would audit the current system and talk to the on-call engineers.', 'Đầu tiên mình sẽ kiểm tra hệ thống hiện tại và nói chuyện với kỹ sư trực on-call.', 'Say you would audit the system and talk to on-call engineers.', ['audit', 'system', 'engineers'], 'Good — learn the pain before designing the cure.', 'Tốt — hiểu nỗi đau trước khi thiết kế liều thuốc.'),
      ),
    ],
  ),
  episode(
    'work',
    'work-deadline',
    'Deadline Diplomacy',
    'B2',
    'san-francisco',
    'A product stand-up that is running five minutes over.',
    'Grace',
    'Grace is a product manager balancing a nervous client, a tired team, and a Friday deadline.',
    [
      turn(
        'The client wants the new dashboard by Friday. Can the team realistically deliver?',
        'Khách muốn dashboard mới trước thứ Sáu. Nhóm có thể giao thực tế không?',
        branch('friendly', 'We can deliver the core dashboard, but not the export feature.', 'Tụi mình có thể giao dashboard cốt lõi, nhưng chưa làm được tính năng xuất dữ liệu.', 'Commit to the core dashboard and name the feature you cannot finish.', ['core', 'dashboard', 'export'], 'Good. If I move export to next week, what do you need from me?', 'Tốt. Nếu mình dời xuất dữ liệu sang tuần sau, bạn cần gì từ mình?'),
        branch('direct', 'Friday is too soon. Tuesday is realistic for the full scope.', 'Thứ Sáu quá sớm. Thứ Ba là thực tế cho toàn bộ phạm vi.', 'Push back and propose Tuesday for the full scope.', ['friday', 'tuesday', 'realistic'], 'I can defend Tuesday if we show the trade-off clearly.', 'Mình có thể bảo vệ thứ Ba nếu chúng ta thể hiện đánh đổi rõ ràng.'),
      ),
      turn(
        'What is the main risk if we keep Friday?',
        'Rủi ro chính nếu giữ thứ Sáu là gì?',
        branch('friendly', 'The team would skip testing, and the client might find bugs in the demo.', 'Nhóm sẽ bỏ qua kiểm thử, và khách có thể gặp lỗi ngay trong buổi demo.', 'Explain the testing risk and demo bugs.', ['testing', 'bugs', 'demo'], 'That is a risk I am not willing to take. Let us reset expectations.', 'Đó là rủi ro mình không muốn nhận. Hãy đặt lại kỳ vọng.'),
        branch('honest', 'We would need overtime, and quality would drop quietly.', 'Tụi mình sẽ phải làm thêm giờ, và chất lượng sẽ giảm một cách âm thầm.', 'Admit overtime and quiet quality loss are the main risks.', ['overtime', 'quality', 'drop'], 'Quiet quality loss is the most expensive kind. Thank you.', 'Chất lượng giảm âm thầm là loại đắt nhất. Cảm ơn bạn.'),
      ),
      turn(
        'How should we explain the new plan to the client?',
        'Chúng ta nên giải thích kế hoạch mới với khách thế nào?',
        branch('friendly', 'Let us lead with what they get on Friday, then explain the follow-up.', 'Hãy nói trước những gì họ nhận được thứ Sáu, rồi giải thích phần tiếp theo.', 'Suggest leading with Friday value, then the follow-up.', ['lead', 'friday', 'follow'], 'Clear and calm. Can you draft the first two lines?', 'Rõ ràng và bình tĩnh. Bạn soạn hai câu đầu nhé?'),
        branch('direct', 'We should be honest: Friday is a partial release, not the full product.', 'Chúng ta nên thẳng thắn: thứ Sáu là bản phát hành một phần, không phải sản phẩm đầy đủ.', 'Be direct that Friday is a partial release.', ['honest', 'partial', 'full'], 'Agreed. Clarity now saves a much harder call later.', 'Đồng ý. Rõ ràng bây giờ tránh một cuộc gọi khó hơn sau này.'),
      ),
    ],
  ),
  episode(
    'work',
    'work-offer',
    'The Offer Conversation',
    'B2',
    'san-francisco',
    'A sunny meeting room with an offer letter face down on the table.',
    'Priya',
    'Priya wants a clear yes or no, but she respects a candidate who negotiates kindly.',
    [
      turn(
        'We would like to make you an offer. How does the role sound so far?',
        'Chúng mình muốn gửi bạn một lời đề nghị. Đến giờ bạn thấy vai trò này thế nào?',
        branch('friendly', 'It sounds exciting. I would love to hear more about the team.', 'Nghe rất hấp dẫn. Mình rất muốn nghe thêm về đội ngũ.', 'Show enthusiasm and ask about the team.', ['exciting', 'hear', 'team'], 'The team is small, kind and very serious about code review.', 'Đội ngũ nhỏ, tử tế và rất nghiêm túc với việc review code.'),
        branch('direct', 'I am interested. What is the salary range for this level?', 'Mình quan tâm. Khung lương cho cấp này là bao nhiêu?', 'Say you are interested and ask for the salary range.', ['interested', 'salary', 'range'], 'It is posted internally, but I can share where we see you.', 'Khung này có công khai nội bộ, nhưng mình có thể chia sẻ mức đề xuất cho bạn.'),
      ),
      turn(
        'What matters most to you in your next role?',
        'Điều gì quan trọng nhất với bạn ở vai trò tiếp theo?',
        branch('friendly', 'Growth and a manager who gives clear feedback.', 'Sự phát triển và một quản lý góp ý rõ ràng.', 'Prioritise growth and clear feedback from a manager.', ['growth', 'manager', 'feedback'], 'Then you will like the weekly one-to-ones. They are not optional.', 'Vậy bạn sẽ thích các buổi trao đổi hàng tuần. Chúng không phải tùy chọn.'),
        branch('honest', 'Honestly, work-life balance. I do my best work at a sustainable pace.', 'Thành thật mà nói, cân bằng công việc và cuộc sống. Mình làm tốt nhất ở nhịp độ bền vững.', 'Admit that sustainable work-life balance matters most.', ['balance', 'sustainable', 'pace'], 'That is not a weakness. We plan for the long run.', 'Đó không phải điểm yếu. Chúng mình lập kế hoạch dài hạn.'),
      ),
      turn(
        'If we meet your number, is there anything else you need?',
        'Nếu chúng mình đáp ứng mức bạn mong muốn, bạn còn cần gì nữa không?',
        branch('friendly', 'A clear onboarding plan would make the decision easy.', 'Một kế hoạch hội nhập rõ ràng sẽ giúp mình dễ quyết định.', 'Ask for a clear onboarding plan.', ['clear', 'onboarding', 'easy'], 'I will send the first-month plan with the written offer.', 'Mình sẽ gửi kế hoạch tháng đầu kèm đề nghị bằng văn bản.'),
        branch('direct', 'I would like the offer in writing before I decide.', 'Mình muốn nhận đề nghị bằng văn bản trước khi quyết định.', 'Request the offer in writing before deciding.', ['offer', 'writing', 'decide'], 'Of course. You will have it before noon tomorrow.', 'Tất nhiên. Bạn sẽ nhận được trước trưa mai.'),
      ),
    ],
  ),
];

const debateEpisodes: DialogueEpisode[] = [
  episode(
    'debate',
    'debate-endings',
    'The Ending Debate',
    'B2',
    'tokyo',
    'A tiny cinema cafe after a late screening, popcorn bowls empty.',
    'Kenji',
    'Kenji is a film programmer who loves a bold ending and a respectful argument.',
    [
      turn(
        'So, the ending — brilliant or a total cop-out?',
        'Vậy cái kết — xuất sắc hay hoàn toàn là lừa dối?',
        branch('friendly', 'I thought it was bold. Leaving the answer open made the film stay with me.', 'Mình thấy nó táo bạo. Để câu trả lời mở khiến bộ phim ở lại trong mình.', 'Argue the open ending is bold and memorable.', ['bold', 'open', 'stay'], 'Interesting. For me it felt like the writer ran out of ideas.', 'Thú vị đấy. Với mình nó giống như biên kịch hết ý tưởng.'),
        branch('direct', 'Honestly, I was disappointed. It solved nothing.', 'Thành thật mà nói, mình thất vọng. Nó không giải quyết gì cả.', 'Disagree directly and say the ending solved nothing.', ['disappointed', 'solved', 'nothing'], 'Fair. What would you have changed?', 'Hợp lý. Bạn sẽ thay đổi gì?'),
      ),
      turn(
        'Do you think ambiguity is a strength or just lazy writing?',
        'Bạn nghĩ mơ hồ là điểm mạnh hay chỉ là viết lười?',
        branch('friendly', 'It depends. If the clues are there, ambiguity invites the audience in.', 'Còn tùy. Nếu có manh mối, mơ hồ mời khán giả tham gia.', 'Argue that ambiguity works when the clues are present.', ['depends', 'clues', 'audience'], 'That is a fair distinction. A puzzle versus a blank page.', 'Phân biệt hợp lý đấy. Một câu đố so với trang giấy trắng.'),
        branch('honest', 'Sometimes it is lazy, but sometimes it is the most honest ending.', 'Đôi khi là lười, nhưng đôi khi là cái kết chân thật nhất.', 'Admit ambiguity can be either lazy or honest.', ['lazy', 'honest', 'sometimes'], 'I can agree with that. Real life rarely gives us a final scene.', 'Mình đồng ý. Đời thật hiếm khi cho ta cảnh kết.'),
      ),
      turn(
        'Would you recommend the film to a friend who hates slow movies?',
        'Bạn có giới thiệu phim cho người bạn ghét phim chậm không?',
        branch('friendly', 'Not that friend. But I would recommend it to anyone who loves atmosphere.', 'Không phải người bạn đó. Nhưng mình sẽ giới thiệu cho ai thích không khí.', 'Give a conditional recommendation based on taste.', ['not', 'recommend', 'atmosphere'], 'A precise recommendation. That is a rare skill.', 'Một lời giới thiệu chính xác. Đó là kỹ năng hiếm.'),
        branch('funny', 'Only if they enjoy three hours of staring at rain.', 'Chỉ khi họ thích ba tiếng nhìn mưa.', 'Make a playful joke about the film being slow.', ['hours', 'staring', 'rain'], 'You just described my perfect Sunday.', 'Bạn vừa mô tả chủ nhật hoàn hảo của mình.'),
      ),
    ],
  ),
  episode(
    'debate',
    'debate-games',
    'Game Review Standoff',
    'B2',
    'tokyo',
    'A game bar with neon controllers and a scoreboard nobody understands.',
    'Yuna',
    'Yuna reviews indie games and defends gameplay over graphics every single time.',
    [
      turn(
        'Be honest — did the game deserve Game of the Year?',
        'Nói thật đi — game đó có xứng đáng Game of the Year không?',
        branch('friendly', 'I think so. The mechanics were fresh and the pacing was excellent.', 'Mình nghĩ có. Cơ chế mới mẻ và nhịp độ xuất sắc.', 'Defend the win with mechanics and pacing.', ['mechanics', 'pacing', 'fresh'], 'Fresh, yes. But the story was forgettable.', 'Mới mẻ thì đúng. Nhưng cốt truyện dễ quên.'),
        branch('direct', 'No. It was polished, but it did nothing new.', 'Không. Nó bóng bẩy nhưng không có gì mới.', 'Disagree and argue it was polished but unoriginal.', ['polished', 'nothing', 'new'], 'Ouch. Polished but safe — that is a fair criticism.', 'Đau đấy. Bóng bẩy nhưng an toàn — phê bình hợp lý.'),
      ),
      turn(
        'What matters more to you: story or gameplay?',
        'Điều gì quan trọng hơn với bạn: cốt truyện hay lối chơi?',
        branch('friendly', 'Gameplay first. A great story cannot save controls that feel bad.', 'Lối chơi trước. Cốt truyện hay không cứu được điều khiển dở.', 'Argue gameplay comes first because bad controls ruin a story.', ['gameplay', 'story', 'controls'], 'I respect that. A beautiful cutscene cannot fix frustration.', 'Mình tôn trọng điều đó. Cảnh cắt đẹp không sửa được sự bực bội.'),
        branch('honest', 'Honestly, I need both. I remember stories longer than mechanics.', 'Thành thật mà nói, mình cần cả hai. Mình nhớ cốt truyện lâu hơn cơ chế.', 'Say you need both but remember stories longer.', ['both', 'stories', 'remember'], 'Me too. The mechanics fade; the ending stays.', 'Mình cũng vậy. Cơ chế phai, cái kết ở lại.'),
      ),
      turn(
        'Would you pay full price for a six-hour game?',
        'Bạn có trả full giá cho game sáu tiếng không?',
        branch('friendly', 'If those six hours are unforgettable, yes. I pay for density, not length.', 'Nếu sáu tiếng đó không thể quên, có. Mình trả cho độ đặc, không phải độ dài.', 'Justify paying full price for quality over length.', ['unforgettable', 'density', 'length'], 'Density over length. I am stealing that phrase.', 'Đặc hơn dài. Mình sẽ mượn câu đó.'),
        branch('direct', 'No. I wait for a sale unless the game is exceptional.', 'Không. Mình chờ giảm giá trừ khi game đặc biệt.', 'Say you usually wait for a sale unless it is exceptional.', ['sale', 'exceptional', 'wait'], 'A disciplined buyer. My wishlist is not so disciplined.', 'Một người mua kỷ luật. Danh sách ước của mình không được vậy.'),
      ),
    ],
  ),
  episode(
    'debate',
    'debate-tech',
    'Tech or Tradition?',
    'B2',
    'tokyo',
    'A wood-panelled cafe where an old radio competes with a new tablet.',
    'Hiro',
    'Hiro is a teacher who loves old tools and new possibilities equally.',
    [
      turn(
        'Do you think AI will make language learning easier or lazier?',
        'Bạn nghĩ AI sẽ khiến việc học ngôn ngữ dễ hơn hay lười hơn?',
        branch('friendly', 'Easier, if we use it for feedback instead of replacing real conversation.', 'Dễ hơn, nếu mình dùng nó để phản hồi thay vì thay thế hội thoại thật.', 'Argue AI helps when used for feedback, not replacing conversation.', ['easier', 'feedback', 'conversation'], 'A balanced take. The tool matters less than the habit.', 'Một góc nhìn cân bằng. Công cụ không quan trọng bằng thói quen.'),
        branch('direct', 'Lazier. People may practise with a machine instead of risking mistakes.', 'Lười hơn. Người ta có thể luyện với máy thay vì dám mắc lỗi.', 'Warn that AI may replace brave human practice.', ['lazier', 'machine', 'mistakes'], 'The real risk is avoiding embarrassment, not the technology.', 'Rủi ro thật là né tránh ngượng ngùng, không phải công nghệ.'),
      ),
      turn(
        'Would you rather learn from a patient machine or an impatient human?',
        'Bạn thích học từ một cỗ máy kiên nhẫn hay một con người thiếu kiên nhẫn?',
        branch('funny', 'The machine never sighs when I say “rice” wrong ten times.', 'Cỗ máy không bao giờ thở dài khi mình nói sai “rice” mười lần.', 'Make a light joke about a patient machine.', ['machine', 'sighs', 'wrong'], 'True, but the human remembers your progress at dinner.', 'Đúng, nhưng con người nhớ tiến bộ của bạn vào bữa tối.'),
        branch('friendly', 'A patient human, because they can read the room.', 'Một con người kiên nhẫn, vì họ hiểu được không khí.', 'Prefer a patient human who reads the room.', ['human', 'patient', 'room'], 'That is the teacher we all remember.', 'Đó là người thầy ai cũng nhớ.'),
      ),
      turn(
        'What is one old-fashioned learning habit you still keep?',
        'Một thói quen học tập cũ mà bạn vẫn giữ là gì?',
        branch('friendly', 'I still write new words by hand. It slows me down in a good way.', 'Mình vẫn viết từ mới bằng tay. Nó làm mình chậm lại theo cách tốt.', 'Share handwriting new words as a useful slow habit.', ['write', 'hand', 'slow'], 'Handwriting forces attention. My phone just forces scrolling.', 'Viết tay buộc phải chú ý. Điện thoại mình chỉ buộc phải lướt.'),
        branch('honest', 'Reading aloud every morning, even when I feel awkward.', 'Đọc to mỗi sáng, kể cả khi mình thấy ngượng.', 'Admit you read aloud every morning despite awkwardness.', ['reading', 'aloud', 'morning'], 'Awkward is where the growth happens.', 'Ngượng ngùng chính là nơi sự trưởng thành diễn ra.'),
      ),
    ],
  ),
  episode(
    'debate',
    'debate-book-film',
    'The Book vs Film Debate',
    'B2',
    'tokyo',
    'A bookshop cafe where the film poster is already on the wall.',
    'Kenji',
    'Kenji has strong opinions about adaptations and an even stronger loyalty to bookshops.',
    [
      turn(
        'They are making a film of your favourite book. Excited or worried?',
        'Họ đang làm phim từ cuốn sách yêu thích của bạn. Hào hứng hay lo lắng?',
        branch('friendly', 'Cautiously excited. The casting will make or break it.', 'Hào hứng một cách thận trọng. Việc chọn diễn viên sẽ quyết định thành bại.', 'Say you are cautiously excited and that casting matters most.', ['excited', 'casting', 'break'], 'Exactly. One wrong lead and the whole tone changes.', 'Chính xác. Sai một vai chính là đổi cả tông phim.'),
        branch('direct', 'Worried. The book’s ending will never work on screen.', 'Lo lắng. Cái kết của sách sẽ không bao giờ hợp với màn ảnh.', 'Admit you are worried the book ending will not work on screen.', ['worried', 'ending', 'screen'], 'A bold claim. What would you change?', 'Một khẳng định táo bạo. Bạn sẽ thay đổi gì?'),
      ),
      turn(
        'What would you keep from the book, no matter what?',
        'Bạn sẽ giữ gì từ cuốn sách, dù thế nào đi nữa?',
        branch('friendly', 'The quiet conversations. Those carry the whole story.', 'Những cuộc trò chuyện nhỏ. Chúng gánh cả câu chuyện.', 'Name the quiet conversations as the heart of the book.', ['quiet', 'conversations', 'story'], 'Yes. The silence between people is the real plot.', 'Đúng. Sự im lặng giữa người với người mới là cốt truyện thật.'),
        branch('funny', 'The food descriptions. I want a very long dinner scene.', 'Những đoạn miêu tả đồ ăn. Mình muốn một cảnh ăn tối thật dài.', 'Joke that you want to keep the long food descriptions.', ['food', 'long', 'dinner'], 'A three-hour dinner scene. The studio will love that.', 'Một cảnh ăn tối ba tiếng. Hãng phim sẽ thích lắm đây.', 2),
      ),
      turn(
        'Do you judge a film differently when you have read the book?',
        'Bạn có đánh giá phim khác đi khi đã đọc sách không?',
        branch('friendly', 'Yes, but I try to give the film its own space.', 'Có, nhưng mình cố cho bộ phim không gian riêng.', 'Admit you judge differently but try to give the film space.', ['yes', 'film', 'space'], 'That is generous. Most readers never manage it.', 'Rộng lượng đấy. Hầu hết người đọc không làm được vậy.'),
        branch('honest', 'I try, but the book is always whispering in my ear.', 'Mình cố, nhưng cuốn sách luôn thì thầm bên tai.', 'Confess that the book keeps influencing your view.', ['try', 'book', 'ear'], 'A honest answer. The book always has the first draft advantage.', 'Một câu trả lời thật thà. Sách luôn có lợi thế bản nháp đầu tiên.'),
      ),
    ],
  ),
];

const crisisEpisodes: DialogueEpisode[] = [
  episode(
    'crisis',
    'crisis-wrong-order',
    'The Wrong Order',
    'B2',
    'singapore',
    'A busy cafe counter, three orders waiting and one very confused customer.',
    'Nora',
    'Nora is the shift manager. She fixes mistakes calmly and expects her team to do the same.',
    [
      turn(
        'Excuse me, I ordered a hot chocolate, not an iced coffee. Could you check?',
        'Xin lỗi, mình gọi sô-cô-la nóng, không phải cà phê đá. Bạn kiểm tra được không?',
        branch('friendly', 'I am so sorry about that. Let me remake it right away.', 'Mình rất xin lỗi. Để mình làm lại ngay.', 'Apologise sincerely and offer to remake the drink immediately.', ['sorry', 'remake', 'right'], 'Thank you. I appreciate you sorting it out quickly.', 'Cảm ơn bạn. Mình trân trọng việc bạn xử lý nhanh.'),
        branch('direct', 'Let me check the receipt. If we made a mistake, we will fix it now.', 'Để mình kiểm tra hóa đơn. Nếu tụi mình làm sai, sẽ sửa ngay.', 'Check the receipt and promise to fix a real mistake immediately.', ['check', 'receipt', 'fix'], 'That is fair. Here is the receipt.', 'Hợp lý. Hóa đơn đây.'),
      ),
      turn(
        'The coffee is already made, but the hot chocolate will take four minutes. Is that okay?',
        'Cà phê đã làm rồi, nhưng sô-cô-la nóng sẽ mất bốn phút. Được không?',
        branch('friendly', 'Four minutes is fine. Could I also get a glass of water while I wait?', 'Bốn phút không sao. Mình có thể xin một ly nước trong lúc chờ không?', 'Accept the wait and ask for water meanwhile.', ['fine', 'water', 'wait'], 'Of course. And I will add a cookie for the trouble.', 'Tất nhiên. Mình sẽ thêm một cái bánh quy vì sự bất tiện.'),
        branch('direct', 'I am in a hurry. Can you refund it instead?', 'Mình đang gấp. Bạn hoàn tiền thay được không?', 'Say you are in a hurry and ask for a refund.', ['hurry', 'refund', 'instead'], 'Absolutely. I will process the refund and keep the water free.', 'Chắc chắn. Mình sẽ hoàn tiền và tặng ly nước.'),
      ),
      turn(
        'I have refunded the coffee and here is your hot chocolate. Again, I am sorry.',
        'Mình đã hoàn tiền cà phê và đây là sô-cô-la nóng của bạn. Một lần nữa, mình xin lỗi.',
        branch('friendly', 'No worries, these things happen. Thanks for handling it so well.', 'Không sao, chuyện này hay xảy ra mà. Cảm ơn bạn đã xử lý tốt.', 'Forgive the mistake and compliment the recovery.', ['worries', 'happen', 'handling'], 'You just made my shift better. Enjoy the rest of your evening.', 'Bạn vừa khiến ca làm của mình tốt hơn. Tận hưởng buổi tối nhé.'),
        branch('funny', 'If the hot chocolate is good enough, I might forget the whole thing.', 'Nếu sô-cô-la đủ ngon, có khi mình quên luôn chuyện này.', 'Joke that good hot chocolate can erase the mistake.', ['good', 'forget', 'whole'], 'Challenge accepted. Tell me if it works.', 'Nhận thách thức. Nói mình biết nếu nó hiệu quả nhé.', 2),
      ),
    ],
  ),
  episode(
    'crisis',
    'crisis-angry-client',
    'The Angry Client',
    'C1',
    'singapore',
    'A video call where the client has cancelled twice and patience is thin.',
    'Mr. Cole',
    'Mr. Cole is a client who values straight answers more than pleasant phrases.',
    [
      turn(
        'This is the second delay. Frankly, I am losing confidence in your team.',
        'Đây là lần trễ thứ hai. Thẳng thắn mà nói, tôi đang mất niềm tin vào nhóm của bạn.',
        branch('direct', 'You are right to be concerned. I will give you the facts, not excuses.', 'Ông lo lắng là đúng. Tôi sẽ đưa ra sự thật, không phải lý do.', 'Acknowledge the concern and promise facts, not excuses.', ['right', 'facts', 'excuses'], 'Good. Start with why the date moved.', 'Tốt. Bắt đầu bằng lý do ngày giao bị dời.'),
        branch('friendly', 'I understand completely. Can I walk you through what went wrong and the new date?', 'Tôi hoàn toàn hiểu. Tôi có thể trình bày điều gì đã sai và ngày mới không?', 'Empathise and offer a clear walkthrough of the issue and new date.', ['understand', 'wrong', 'date'], 'Yes. Keep it short and specific.', 'Được. Hãy ngắn gọn và cụ thể.'),
      ),
      turn(
        'Why should I believe the new date will be different?',
        'Tại sao tôi nên tin ngày mới sẽ khác?',
        branch('direct', 'Because we have removed the dependency that caused both delays, and I will send weekly proof.', 'Vì chúng tôi đã loại bỏ phụ thuộc gây ra cả hai lần trễ, và tôi sẽ gửi bằng chứng hàng tuần.', 'Explain the removed dependency and weekly proof.', ['removed', 'dependency', 'weekly'], 'Weekly proof. I can work with that.', 'Bằng chứng hàng tuần. Tôi có thể chấp nhận.'),
        branch('honest', 'You should not believe it on faith. Let us agree on a checkpoint next Friday.', 'Ông không nên tin chỉ vì lời hứa. Hãy thống nhất một mốc kiểm tra thứ Sáu tới.', 'Refuse blind faith and propose a Friday checkpoint.', ['faith', 'checkpoint', 'friday'], 'A checkpoint I can see. That is a real answer.', 'Một mốc kiểm tra tôi thấy được. Đó là câu trả lời thật.'),
      ),
      turn(
        'If next Friday slips, what happens?',
        'Nếu thứ Sáu tới trượt, chuyện gì xảy ra?',
        branch('direct', 'Then I will escalate to my director and we will bring in extra engineers at our cost.', 'Khi đó tôi sẽ báo lên giám đốc và đưa thêm kỹ sư vào với chi phí của chúng tôi.', 'Commit to escalation and extra engineers at your cost.', ['escalate', 'extra', 'cost'], 'That is the accountability I needed to hear.', 'Đó là trách nhiệm tôi cần nghe.'),
        branch('friendly', 'We would freeze new work and focus entirely on your delivery until it is done.', 'Chúng tôi sẽ đóng băng công việc mới và tập trung hoàn toàn vào việc giao hàng cho ông.', 'Promise to freeze new work and focus on delivery.', ['freeze', 'focus', 'delivery'], 'A clear priority. Let us put that in writing.', 'Ưu tiên rõ ràng. Hãy ghi điều đó vào văn bản.'),
      ),
    ],
  ),
  episode(
    'crisis',
    'crisis-rescue',
    'The Last-Minute Rescue',
    'C1',
    'dublin',
    'A conference room ten minutes before a live demo, and the Wi-Fi just died.',
    'Devi',
    'Devi leads operations. She stays calm by making the next decision smaller.',
    [
      turn(
        'The Wi-Fi is down and the demo starts in ten minutes. What is our plan?',
        'Wi-Fi hỏng và buổi demo bắt đầu sau mười phút. Kế hoạch của chúng ta là gì?',
        branch('direct', 'Switch to the offline build, use my phone hotspot, and cut the live data section.', 'Chuyển sang bản offline, dùng hotspot điện thoại mình, và bỏ phần dữ liệu trực tiếp.', 'Propose offline build, hotspot, and cutting live data.', ['offline', 'hotspot', 'cut'], 'Clear. You take the laptop; I will tell the room.', 'Rõ ràng. Bạn phụ trách laptop; mình sẽ thông báo với khán phòng.'),
        branch('friendly', 'Let us test the hotspot first. If it holds, we keep the demo but skip questions.', 'Hãy thử hotspot trước. Nếu ổn, mình giữ demo nhưng bỏ phần hỏi đáp.', 'Test the hotspot and trim the Q&A if stable.', ['test', 'hotspot', 'skip'], 'Good. Two minutes to test, no more.', 'Tốt. Hai phút để thử, không hơn.'),
      ),
      turn(
        'If the hotspot fails on stage, what do we say to the audience?',
        'Nếu hotspot hỏng trên sân khấu, chúng ta nói gì với khán giả?',
        branch('direct', 'Tell them the truth and show the recorded walkthrough instead.', 'Nói thật và trình chiếu bản ghi walkthrough thay thế.', 'Be transparent and fall back to the recorded walkthrough.', ['truth', 'recorded', 'walkthrough'], 'Transparent and prepared. That is the right tone.', 'Minh bạch và có phương án. Đúng tông rồi.'),
        branch('friendly', 'We keep it light: “Technology has opinions. Here is the offline version.”', 'Giữ nhẹ nhàng: “Công nghệ có ý kiến riêng. Đây là bản offline.”', 'Use a light line and pivot to the offline version.', ['light', 'technology', 'offline'], 'A little humour buys us thirty seconds.', 'Một chút hài hước mua cho ta ba mươi giây.'),
      ),
      turn(
        'Good. After the demo, what is the one thing we must fix first?',
        'Tốt. Sau demo, điều đầu tiên chúng ta phải sửa là gì?',
        branch('direct', 'The single point of failure. One router should never take down a client demo.', 'Điểm hỏng duy nhất. Một router không bao giờ được làm sập demo khách hàng.', 'Identify the single point of failure as the first fix.', ['failure', 'router', 'demo'], 'Exactly. I will open the incident review tonight.', 'Chính xác. Tối nay mình sẽ mở buổi đánh giá sự cố.'),
        branch('friendly', 'Our fallback checklist. We had a plan, but nobody knew where the hotspot was.', 'Danh sách dự phòng. Có kế hoạch nhưng không ai biết hotspot ở đâu.', 'Fix the fallback checklist and hotspot visibility.', ['fallback', 'checklist', 'hotspot'], 'Process, not just hardware. Well spotted.', 'Quy trình, không chỉ phần cứng. Nhìn ra tốt lắm.'),
      ),
    ],
  ),
  episode(
    'crisis',
    'crisis-lost-reservation',
    'The Lost Reservation',
    'C1',
    'dublin',
    'A packed restaurant on a Friday night, and the host is holding an empty page.',
    'Eoin',
    'Eoin runs the floor with calm authority and a talent for finding one more chair.',
    [
      turn(
        'I am sorry, but I cannot find your reservation. We are fully booked.',
        'Mình xin lỗi, nhưng mình không tìm thấy đặt chỗ của bạn. Nhà hàng đã kín chỗ.',
        branch('direct', 'I booked three weeks ago and I have the confirmation here. Could you check again?', 'Mình đặt ba tuần trước và có xác nhận đây. Bạn kiểm tra lại được không?', 'Show your confirmation and ask for another check.', ['booked', 'confirmation', 'check'], 'Let me look more carefully. The spelling may have been changed at the desk.', 'Để mình xem kỹ hơn. Có thể tên đã bị đổi ở quầy.'),
        branch('friendly', 'That is strange. Maybe it is under my colleague’s name — could you look?', 'Lạ thật. Có thể nó đứng tên đồng nghiệp của mình — bạn xem giúp được không?', 'Suggest the booking may be under a colleague’s name.', ['strange', 'colleague', 'look'], 'Good idea. What is their surname?', 'Ý hay đấy. Họ của họ là gì?'),
      ),
      turn(
        'I see a table under a similar name, but it was cancelled this morning.',
        'Mình thấy một bàn dưới tên gần giống, nhưng đã bị hủy sáng nay.',
        branch('direct', 'No one from our group cancelled it. Who made the cancellation?', 'Không ai trong nhóm mình hủy cả. Ai đã hủy vậy?', 'Say nobody cancelled and ask who did.', ['nobody', 'cancelled', 'who'], 'It was cancelled online. I can check the time, but I cannot restore it.', 'Nó bị hủy trực tuyến. Mình có thể kiểm tra giờ, nhưng không khôi phục được.'),
        branch('friendly', 'There may have been a mix-up. Is there anything you can do for us tonight?', 'Có thể đã nhầm lẫn. Tối nay bạn có thể làm gì giúp tụi mình không?', 'Call it a mix-up and ask for any solution tonight.', ['mix-up', 'anything', 'tonight'], 'Let me see. Give me two minutes and I will find something.', 'Để mình xem. Cho mình hai phút, mình sẽ tìm cách.'),
      ),
      turn(
        'I can seat you at the bar in twenty minutes, or move you to our sister restaurant.',
        'Mình có thể xếp bạn ở quầy bar sau hai mươi phút, hoặc chuyển sang nhà hàng chị em.',
        branch('direct', 'The sister restaurant works if you can confirm the same menu.', 'Nhà hàng chị em được nếu bạn xác nhận thực đơn giống nhau.', 'Accept the sister restaurant if the menu is the same.', ['sister', 'confirm', 'menu'], 'It is the same kitchen, same menu, and I will call ahead for you.', 'Cùng bếp, cùng thực đơn, và mình sẽ gọi trước cho bạn.'),
        branch('friendly', 'The bar is fine. We are just happy to eat together.', 'Quầy bar cũng được. Tụi mình chỉ vui vì được ăn cùng nhau.', 'Accept the bar seats and keep the mood warm.', ['bar', 'fine', 'together'], 'Then I will bring the first round of bread myself.', 'Vậy mình sẽ tự mang đĩa bánh mì đầu tiên ra.'),
      ),
    ],
  ),
];

export const DIALOGUE_SCENARIOS: DialogueScenario[] = [
  {
    id: 'cafe',
    title: 'Cafe & Daily Life',
    level: 'A2',
    theme: 'Orders, directions and friendly small talk',
    cityId: 'london',
    icon: '☕',
    description: 'Warm, low-pressure everyday English with the people around your local cafe.',
    episodes: withExtra(cafeEpisodes, 'cafe'),
  },
  {
    id: 'travel',
    title: 'Airport & Travel',
    level: 'A2',
    theme: 'Check-in, delays, hotels and recommendations',
    cityId: 'sydney',
    icon: '✈️',
    description: 'Handle real travel surprises with calm, useful sentences.',
    episodes: withExtra(travelEpisodes, 'travel'),
  },
  {
    id: 'small-talk',
    title: 'Small Talk & Friends',
    level: 'B1',
    theme: 'Weekends, invitations and honest compliments',
    cityId: 'new-york',
    icon: '💬',
    description: 'Keep a conversation alive without translating in your head.',
    episodes: withExtra(smallTalkEpisodes, 'small-talk'),
  },
  {
    id: 'work',
    title: 'Work & Tech Interview',
    level: 'B1',
    theme: 'Introductions, projects and deadline negotiation',
    cityId: 'san-francisco',
    icon: '💼',
    description: 'Explain your work clearly and negotiate like a calm professional.',
    episodes: withExtra(workEpisodes, 'work'),
  },
  {
    id: 'debate',
    title: 'Movies, Games & Debates',
    level: 'B2',
    theme: 'Opinions, reviews and respectful disagreement',
    cityId: 'tokyo',
    icon: '🎬',
    description: 'Disagree politely, defend a take, and keep the friendship.',
    episodes: withExtra(debateEpisodes, 'debate'),
  },
  {
    id: 'crisis',
    title: 'Crisis & Negotiation',
    level: 'C1',
    theme: 'Mistakes, angry clients and last-minute rescues',
    cityId: 'dublin',
    icon: '🔥',
    description: 'Stay composed, take responsibility and propose the next move.',
    episodes: withExtra(crisisEpisodes, 'crisis'),
  },
];

export function getScenario(id: string): DialogueScenario | undefined {
  return DIALOGUE_SCENARIOS.find((scenario) => scenario.id === id);
}

export function getEpisode(id: string): { scenario: DialogueScenario; episode: DialogueEpisode } | undefined {
  for (const scenario of DIALOGUE_SCENARIOS) {
    const episode = scenario.episodes.find((item) => item.id === id);
    if (episode) return { scenario, episode };
  }
  return undefined;
}

export function episodesForLevel(level: DialogueEpisode['level']): DialogueEpisode[] {
  return DIALOGUE_SCENARIOS.flatMap((scenario) => scenario.episodes).filter((ep) => ep.level === level);
}
