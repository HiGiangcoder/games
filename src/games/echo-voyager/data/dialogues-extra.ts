import type { DialogueBranch, DialogueEpisode, DialogueTurn } from '../engine/types';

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
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
  return { id: `${tone}-${slug}`, tone, text, translation, mission, keywords, reply, replyTranslation, trust };
}

function turn(npc: string, npcTranslation: string, ...branches: DialogueBranch[]): DialogueTurn {
  return { npc, npcTranslation, branches };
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

export const EXTRA_CAFE_EPISODES: DialogueEpisode[] = [
  episode(
    'cafe',
    'cafe-book-club',
    'The Book Club Table',
    'A2',
    'london',
    'A crowded cafe where three book clubs are fighting for the same corner.',
    'Holly',
    'Holly runs the mystery book club and always carries two spare copies of this month’s pick.',
    [
      turn(
        'Is this seat free? Every table in here has been taken by a book club tonight.',
        'Chỗ này trống không? Tối nay quán kín hết bàn vì các câu lạc bộ sách.',
        branch('friendly', 'Go ahead! Are you here for the mystery club?', 'Bạn cứ ngồi đi! Bạn đến cho câu lạc bộ trinh thám à?', 'Offer the seat and ask if she is in the mystery club.', ['seat', 'mystery', 'club'], 'Guilty. We are reading a locked-room mystery this month.', 'Đúng rồi. Tháng này tụi mình đọc một vụ án trong phòng kín.'),
        branch('funny', 'Only if you promise not to spoil the ending.', 'Chỉ khi bạn hứa không tiết lộ cái kết.', 'Offer the seat jokingly and ask her not to spoil the book.', ['spoil', 'ending', 'promise'], 'Deal. Spoilers have hurt me before.', 'Chốt. Mình từng bị spoil đau lắm rồi.', 2),
      ),
      turn(
        'What kind of books do you usually read?',
        'Bạn thường đọc loại sách gì?',
        branch('friendly', 'Mostly short stories. I like finishing something in one evening.', 'Chủ yếu là truyện ngắn. Mình thích đọc xong trong một buổi tối.', 'Say you read short stories and explain why you like them.', ['short', 'stories', 'evening'], 'That is efficient reading. I always start three books at once.', 'Đọc hiệu quả thật. Mình thì luôn bắt đầu ba cuốn cùng lúc.'),
        branch('direct', 'Non-fiction, mostly about travel and food.', 'Sách phi hư cấu, chủ yếu về du lịch và ẩm thực.', 'Say you read non-fiction about travel and food.', ['non-fiction', 'travel', 'food'], 'A practical reader. I respect that in a cafe full of novelists.', 'Một người đọc thực dụng. Mình nể điều đó giữa quán toàn người viết tiểu thuyết.'),
      ),
      turn(
        'Would you like to join us next month? We are reading a cozy mystery.',
        'Bạn có muốn tham gia cùng tụi mình tháng sau không? Tụi mình đọc một vụ án nhẹ nhàng.',
        branch('friendly', 'I would love to. What should I bring?', 'Mình rất muốn. Mình cần mang gì?', 'Accept the invitation and ask what to bring.', ['love', 'bring', 'what'], 'Just the book and an opinion. The second part is mandatory.', 'Chỉ cần cuốn sách và một ý kiến. Phần thứ hai là bắt buộc.'),
        branch('direct', 'Maybe. Could you send me the reading list first?', 'Có lẽ. Bạn gửi mình danh sách đọc trước nhé?', 'Ask for the reading list before committing.', ['maybe', 'send', 'list'], 'Smart. I will send it tonight, along with the two best quotes.', 'Khôn đấy. Tối nay mình gửi, kèm hai câu trích hay nhất.'),
      ),
    ],
  ),
];

export const EXTRA_TRAVEL_EPISODES: DialogueEpisode[] = [
  episode(
    'travel',
    'travel-customs',
    'The Customs Question',
    'B1',
    'sydney',
    'The arrivals hall in Sydney, bags circling on the belt and a very straight queue.',
    'Officer Bell',
    'Officer Bell has been asking the same three questions for eleven years and still listens to every answer.',
    [
      turn(
        'Good afternoon. What is the purpose of your visit?',
        'Chào buổi chiều. Mục đích chuyến đi của bạn là gì?',
        branch('friendly', 'I am here on holiday for two weeks.', 'Mình đến nghỉ hai tuần.', 'Say you are on holiday for two weeks.', ['holiday', 'two', 'weeks'], 'Lovely. Anywhere outside the city planned?', 'Tốt quá. Bạn có định đi đâu ngoài thành phố không?'),
        branch('direct', 'Tourism. I am visiting a friend in Auckland first.', 'Du lịch. Mình sẽ đến thăm bạn ở Auckland trước.', 'Explain you are a tourist visiting a friend in Auckland.', ['tourism', 'friend', 'auckland'], 'Then you have a long domestic flight ahead. Enjoy the harbour.', 'Vậy là bạn còn chuyến bay nội địa dài phía trước. Tận hưởng bến cảng nhé.'),
      ),
      turn(
        'How long do you plan to stay, and where will you be staying?',
        'Bạn dự định ở bao lâu, và sẽ ở đâu?',
        branch('friendly', 'About ten days, with a friend in Ponsonby.', 'Khoảng mười ngày, ở nhà bạn mình tại Ponsonby.', 'Say how long you are staying and where.', ['ten', 'days', 'friend'], 'That is a good area. The coffee there is dangerously strong.', 'Khu đó tốt đấy. Cà phê ở đó mạnh đến mức nguy hiểm.'),
        branch('honest', 'Ten days at a hostel, then I might travel south.', 'Mười ngày ở hostel, rồi có thể mình sẽ đi về phía nam.', 'Admit you have a rough plan and might travel south.', ['hostel', 'might', 'south'], 'Flexible plans are fine. Just keep your address updated.', 'Kế hoạch linh hoạt cũng được. Chỉ cần cập nhật địa chỉ thôi.'),
      ),
      turn(
        'Do you have anything to declare? Fresh food, plants, or wooden items?',
        'Bạn có gì cần khai báo không? Thực phẩm tươi, thực vật hay đồ gỗ?',
        branch('friendly', 'Just a bag of dried mango. Should I declare it?', 'Chỉ một túi xoài sấy. Mình có cần khai báo không?', 'Mention the dried mango and ask if it must be declared.', ['mango', 'declare', 'should'], 'Dried fruit is fine, but thank you for asking. That saves us both time.', 'Trái cây sấy thì được, nhưng cảm ơn vì đã hỏi. Vậy cả hai cùng đỡ mất thời gian.'),
        branch('funny', 'Only a lot of photos and one very heavy backpack.', 'Chỉ có một đống ảnh và một cái ba lô rất nặng.', 'Joke that you only bring photos and a heavy backpack.', ['photos', 'backpack', 'heavy'], 'Then welcome to Australia. Try to pack lighter on the way home.', 'Vậy chào mừng đến Úc. Về nhà nhớ đóng đồ nhẹ hơn nhé.', 2),
      ),
    ],
  ),
];

export const EXTRA_SMALL_TALK_EPISODES: DialogueEpisode[] = [
  episode(
    'small-talk',
    'small-talk-climbing',
    'The Blue Route',
    'B1',
    'toronto',
    'A bouldering gym on a Tuesday evening, chalk dust in the air and quiet music.',
    'Elliot',
    'Elliot climbs three times a week and still falls off the same blue route every time.',
    [
      turn(
        'First time here? I have not seen you at this gym before.',
        'Lần đầu đến đây à? Mình chưa thấy bạn ở phòng gym này bao giờ.',
        branch('friendly', 'It is. A colleague said the routes here are beginner-friendly.', 'Đúng vậy. Một đồng nghiệp nói các cung đường ở đây thân thiện với người mới.', 'Confirm it is your first visit and mention your colleague’s tip.', ['first', 'colleague', 'beginner'], 'They are, mostly. Except the blue one, which hates me personally.', 'Đa số là vậy. Trừ cung xanh, nó ghét mình theo kiểu cá nhân.'),
        branch('funny', 'Yes. I have been staring at that wall for ten minutes.', 'Đúng. Mình đã nhìn chằm chằm vào bức tường đó mười phút rồi.', 'Joke that you have just been staring at the wall.', ['staring', 'wall', 'minutes'], 'That is step one. Step two is touching the wall.', 'Đó là bước một. Bước hai là chạm vào tường.', 2),
      ),
      turn(
        'What got you into climbing?',
        'Điều gì khiến bạn đến với leo núi trong nhà?',
        branch('friendly', 'I wanted a hobby that was not another screen.', 'Mình muốn một sở thích không phải thêm một cái màn hình nữa.', 'Explain you wanted a hobby away from screens.', ['hobby', 'screen', 'wanted'], 'Same. My phone stays in the locker and I feel lighter.', 'Giống mình. Điện thoại ở trong tủ và mình thấy nhẹ hơn.'),
        branch('honest', 'Honestly, a friend dragged me here and I stayed.', 'Thành thật mà nói, một người bạn lôi mình đến và mình ở lại luôn.', 'Admit a friend brought you and you stayed.', ['friend', 'dragged', 'stayed'], 'That is how everyone starts. Nobody comes here on purpose.', 'Ai cũng bắt đầu vậy. Chẳng ai đến đây có chủ đích cả.'),
      ),
      turn(
        'Want to try the blue route together? I promise I will not laugh.',
        'Bạn có muốn thử cung xanh cùng mình không? Mình hứa sẽ không cười.',
        branch('friendly', 'Sure, but you go first so I can watch the footwork.', 'Được, nhưng bạn đi trước để mình xem cách đặt chân.', 'Accept and ask him to go first so you can watch.', ['sure', 'first', 'footwork'], 'Fair. Watch my left foot — that is where it always goes wrong.', 'Hợp lý. Chú ý chân trái mình — chỗ đó luôn sai.'),
        branch('direct', 'Maybe after I warm up. Give me five minutes.', 'Có lẽ sau khi mình khởi động. Cho mình năm phút.', 'Ask for five minutes to warm up first.', ['warm', 'five', 'minutes'], 'Take ten. The wall is not going anywhere.', 'Cứ lấy mười phút. Bức tường không đi đâu cả.'),
      ),
    ],
  ),
];

export const EXTRA_WORK_EPISODES: DialogueEpisode[] = [
  episode(
    'work',
    'work-standup',
    'The Nine O’Clock Stand-up',
    'B1',
    'san-francisco',
    'A short video stand-up, eight faces on screen and one shared document.',
    'Alex',
    'Alex runs the stand-up in under ten minutes and defends that limit fiercely.',
    [
      turn(
        'Morning! Quick stand-up — what did you finish yesterday?',
        'Chào buổi sáng! Stand-up nhanh nhé — hôm qua bạn hoàn thành gì?',
        branch('friendly', 'I finished the login flow and shipped it behind a flag.', 'Mình làm xong luồng đăng nhập và phát hành sau một feature flag.', 'Report the finished login flow and how it was shipped.', ['finished', 'login', 'flag'], 'Nice. Any chance we can turn the flag on for the beta users today?', 'Hay đấy. Hôm nay bật flag cho nhóm beta được không?'),
        branch('direct', 'I fixed the billing bug, but I still need a review.', 'Mình sửa xong lỗi thanh toán, nhưng vẫn cần người review.', 'Say you fixed the billing bug and still need a review.', ['fixed', 'billing', 'review'], 'I will review it after this call. Fifteen minutes, no more.', 'Mình sẽ review sau cuộc gọi này. Mười lăm phút, không hơn.'),
      ),
      turn(
        'Any blockers we should know about?',
        'Có trở ngại nào chúng mình nên biết không?',
        branch('friendly', 'The staging database is down, so I cannot test the export yet.', 'Database staging đang sập nên mình chưa test được phần xuất dữ liệu.', 'Explain that the staging database blocks your testing.', ['staging', 'database', 'test'], 'Good catch. I will ping the platform team right after this.', 'Phát hiện tốt. Mình sẽ nhắn nhóm platform ngay sau cuộc gọi.'),
        branch('honest', 'I am waiting on design for the empty state, so I moved on to the API.', 'Mình đang chờ design cho trạng thái trống nên chuyển sang làm API.', 'Say design is the blocker and you switched to the API.', ['waiting', 'design', 'api'], 'Smart move. I will chase the design today.', 'Hay đấy. Hôm nay mình sẽ đôn đốc phần design.'),
      ),
      turn(
        'What is your plan for today?',
        'Kế hoạch hôm nay của bạn là gì?',
        branch('friendly', 'I will finish the unit tests, then help with the release notes.', 'Mình sẽ viết xong unit test, rồi giúp viết ghi chú phát hành.', 'State your plan: finish tests, then help with release notes.', ['tests', 'help', 'release'], 'Perfect. Keep the notes short and human.', 'Tuyệt. Ghi chú ngắn gọn và dễ hiểu nhé.'),
        branch('direct', 'Tests in the morning, then I want to pair on the export bug.', 'Buổi sáng làm test, sau đó mình muốn pair để sửa lỗi xuất dữ liệu.', 'Plan tests in the morning and pairing on the export bug.', ['tests', 'pair', 'export'], 'Ping me at two and I will join.', 'Hai giờ nhắn mình, mình sẽ vào cùng.'),
      ),
    ],
  ),
];

export const EXTRA_DEBATE_EPISODES: DialogueEpisode[] = [
  episode(
    'debate',
    'debate-ai-art',
    'The AI Art Argument',
    'B2',
    'tokyo',
    'An illustration exhibition after-party, wine glasses and one very loaded question.',
    'Rin',
    'Rin is an illustrator who has spent two years watching her industry argue about machines.',
    [
      turn(
        'Be honest — is AI art actually art, or just very fancy copying?',
        'Nói thật đi — nghệ thuật AI có thực sự là nghệ thuật, hay chỉ là sao chép rất hào nhoáng?',
        branch('friendly', 'I think it is a tool, not an artist. The intention still has to come from a person.', 'Mình nghĩ nó là công cụ, không phải nghệ sĩ. Ý đồ vẫn phải đến từ con người.', 'Argue that AI is a tool and intention stays human.', ['tool', 'artist', 'intention'], 'That is the most reasonable sentence I have heard all week.', 'Đó là câu hợp lý nhất mình nghe cả tuần nay.'),
        branch('direct', 'It is copying. Training on someone’s work without permission is not art.', 'Đó là sao chép. Huấn luyện trên tác phẩm của người khác mà không xin phép không phải nghệ thuật.', 'Say directly that unlicensed training is copying, not art.', ['copying', 'permission', 'training'], 'Strongly put. I do not fully agree, but I cannot pretend you are wrong.', 'Mạnh mẽ đấy. Mình không hoàn toàn đồng ý, nhưng không thể nói bạn sai.'),
      ),
      turn(
        'Does it threaten your work as an illustrator?',
        'Nó có đe dọa công việc minh họa của bạn không?',
        branch('friendly', 'A little. Clients now ask for three concepts in the time one used to take.', 'Một chút. Giờ khách đòi ba phương án trong thời gian trước đây làm một.', 'Explain that clients now expect more concepts faster.', ['clients', 'concepts', 'faster'], 'That is the real cost. The pressure, not the machine.', 'Đó mới là cái giá thật. Áp lực, không phải cỗ máy.'),
        branch('honest', 'Honestly, yes — but the clients who value craft are still there.', 'Thành thật mà nói, có — nhưng những khách trân trọng tay nghề vẫn còn.', 'Admit the threat but point to clients who value craft.', ['yes', 'clients', 'craft'], 'A hopeful answer from someone who is still working. I will take it.', 'Một câu trả lời lạc quan từ người vẫn đang làm nghề. Mình chấp nhận.'),
      ),
      turn(
        'Would you ever use it in your own process?',
        'Bạn có bao giờ dùng nó trong quy trình của mình không?',
        branch('friendly', 'For rough thumbnails, maybe. Never for the final piece.', 'Có thể cho phác thảo nhanh. Không bao giờ cho tác phẩm cuối.', 'Say you might use it for thumbnails but never finals.', ['thumbnails', 'maybe', 'final'], 'A clear line. Most people I ask have not decided where theirs is.', 'Một ranh giới rõ ràng. Hầu hết người mình hỏi chưa xác định được ranh giới của họ.'),
        branch('direct', 'No. If I use it even once, I lose the argument.', 'Không. Nếu mình dùng dù chỉ một lần, mình thua cuộc tranh luận này.', 'Refuse on principle and explain why.', ['no', 'once', 'argument'], 'That is an expensive principle. I respect it more than I expected.', 'Một nguyên tắc đắt giá. Mình tôn trọng nó hơn mình tưởng.'),
      ),
    ],
  ),
];

export const EXTRA_CRISIS_EPISODES: DialogueEpisode[] = [
  episode(
    'crisis',
    'crisis-late-release',
    'The Release That Slipped',
    'C1',
    'dublin',
    'A late-evening call, two calendars full of promises and a release that will not ship.',
    'Ms. Byrne',
    'Ms. Byrne has run the account for six years and can forgive a delay, but never a surprise.',
    [
      turn(
        'We promised the client the release would ship on Friday. Nobody has told them it is not ready.',
        'Chúng ta đã hứa với khách bản phát hành sẽ ra vào thứ Sáu. Chưa ai nói với họ là nó chưa sẵn sàng.',
        branch('friendly', 'You are right, and that is on me. I will call them tonight with a new date.', 'Bạn nói đúng, và đó là lỗi của mình. Tối nay mình sẽ gọi cho họ với ngày mới.', 'Own the gap and say you will call the client tonight with a new date.', ['right', 'call', 'date'], 'Good. Bring a date you can actually defend, not a hopeful one.', 'Tốt. Mang theo một ngày bạn thực sự bảo vệ được, không phải ngày hy vọng.'),
        branch('direct', 'We need to tell them now, before they hear it from the beta users.', 'Chúng ta cần nói với họ ngay, trước khi họ nghe từ nhóm beta.', 'Insist on telling the client immediately, before beta users do.', ['tell', 'now', 'before'], 'Agreed. Half an hour of discomfort beats a month of damage control.', 'Đồng ý. Nửa tiếng khó chịu còn hơn một tháng đi dọn hậu quả.'),
      ),
      turn(
        'How do we tell them without losing the account?',
        'Chúng ta nói với họ thế nào mà không mất khách?',
        branch('friendly', 'We lead with what is already working, then give a firm date and a weekly update.', 'Mình nói trước những gì đã chạy được, rồi đưa ngày chắc chắn và cập nhật hàng tuần.', 'Open with what works, then commit to a firm date and weekly updates.', ['working', 'firm', 'weekly'], 'That is a plan, not an apology. They respond better to plans.', 'Đó là kế hoạch, không phải lời xin lỗi. Họ phản ứng tốt hơn với kế hoạch.'),
        branch('honest', 'Honestly, we cannot guarantee it. We should say so and offer a phased launch.', 'Thành thật mà nói, chúng ta không thể đảm bảo. Nên nói rõ và đề nghị phát hành theo giai đoạn.', 'Admit you cannot guarantee it and propose a phased launch.', ['guarantee', 'phased', 'launch'], 'The phased launch might actually save the relationship. Draft it tonight.', 'Phát hành theo giai đoạn có thể cứu được mối quan hệ này. Tối nay soạn đi.'),
      ),
      turn(
        'What do we do for the team that has been working weekends?',
        'Chúng ta làm gì cho đội đã làm việc cả cuối tuần?',
        branch('friendly', 'Give them Monday off, all of them. I will cover the client call.', 'Cho họ nghỉ thứ Hai, tất cả. Mình sẽ lo cuộc gọi với khách.', 'Offer Monday off for the team and cover the client call yourself.', ['monday', 'cover', 'team'], 'Do it, and put it in writing before anyone changes their mind.', 'Làm đi, và viết ra giấy trước khi có ai đổi ý.'),
        branch('direct', 'No more weekend work until we have a realistic schedule.', 'Không làm cuối tuần nữa cho đến khi có lịch trình thực tế.', 'Stop weekend work until the schedule is realistic.', ['weekend', 'realistic', 'schedule'], 'Bold. If the date slips again, we own that too.', 'Táo bạo đấy. Nếu ngày lại trượt, chúng ta cũng phải nhận.'),
      ),
    ],
  ),
];

export const EXTRA_DIALOGUE_EPISODES: DialogueEpisode[] = [
  ...EXTRA_CAFE_EPISODES,
  ...EXTRA_TRAVEL_EPISODES,
  ...EXTRA_SMALL_TALK_EPISODES,
  ...EXTRA_WORK_EPISODES,
  ...EXTRA_DEBATE_EPISODES,
  ...EXTRA_CRISIS_EPISODES,
];
