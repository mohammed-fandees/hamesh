import type { SupportedLanguage } from './preferences';

/**
 * What's New — the user-facing history of Hamesh, in both interface
 * languages.
 *
 * Deliberately hand-written rather than generated from `CHANGELOG.md`: the
 * changelog is written for whoever maintains this repo (root causes, file
 * names, PR groupings) and only in English. This is the same history told to
 * the person using the extension — what changed for them, in their language.
 *
 * Keeping it here, as typed data, means the page needs no network, no
 * bundled markdown parser, and no build step; and because it's plain data,
 * `pnpm release:validate` can refuse to tag a version that forgot to add its
 * entry (see `tooling/release/version.ts`).
 *
 * Newest first — that ordering is asserted by this module's tests rather
 * than sorted at runtime, so a mis-filed entry is caught in CI instead of
 * silently reordering the page.
 */

/** One line of "here's what changed", in both languages. */
export interface ReleaseNoteItem {
  en: string;
  ar: string;
}

/** A link a release line ends with. Always an address on Hamesh's own GitHub: what a reader is sent
 *  to is data in this file, never built from anything they typed. */
export interface ReleaseNoteLink {
  href: string;
  en: string;
  ar: string;
}

/** A line of a release: its words, and optionally one link after them. */
export interface ReleaseNoteEntry extends ReleaseNoteItem {
  link?: ReleaseNoteLink;
}

export interface ReleaseNote {
  /** MAJOR.MINOR.PATCH, matching the tag and the manifest. */
  version: string;
  /** ISO calendar date (YYYY-MM-DD) the version was released. */
  date: string;
  /** A few words naming the release, shown beside the version number. */
  title: ReleaseNoteItem;
  items: ReleaseNoteEntry[];
}

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: '2.4.1',
    date: '2026-12-17',
    title: {
      en: 'Fixes for changing pages, Udemy and fullscreen',
      ar: 'إصلاحات للصفحات المتغيّرة، وUdemy، والشاشة الكاملة',
    },
    items: [
      {
        en: 'Improved notes on parts of a page that change in place. When a site shows something else in the same spot, such as another order, card or tab, the note is now much less likely to land on the wrong content. Some sites may still get it wrong.',
        ar: 'تحسين للملاحظات على أجزاء الصفحة التي يتغيّر محتواها في مكانه. حين يعرض الموقع شيئًا آخر في المكان نفسه، كطلب أو بطاقة أو تبويب آخر، صار احتمال وقوع الملاحظة على المحتوى الخطأ أقل بكثير. وقد تبقى بعض المواقع تخطئ.',
      },
      {
        en: "Fixed video notes not showing on Udemy's timeline.",
        ar: 'إصلاح عدم ظهور ملاحظات الفيديو على الخط الزمني في Udemy.',
      },
      {
        en: 'Fixed the note box not opening, and markers disappearing, when a video is in fullscreen.',
        ar: 'إصلاح عدم فتح صندوق الملاحظة، واختفاء العلامات، حين يكون الفيديو في الشاشة الكاملة.',
      },
      {
        en: "Video notes you wrote on Udemy before this update won't reattach to the video. New ones will.",
        ar: 'ملاحظات الفيديو التي كتبتها على Udemy قبل هذا التحديث لن ترتبط بالفيديو، أما الجديدة فسترتبط.',
      },
      {
        en: 'If you hit the same problem on another video player, please open a ticket as soon as you can, so we can fix it.',
        ar: 'إن واجهت المشكلة نفسها على مشغّل فيديو آخر، فسارع بفتح تذكرة بها لنُصلحها.',
        link: {
          href: 'https://github.com/mohammed-fandees/hamesh/issues/new?template=bug_report.yml',
          en: 'Open a new ticket',
          ar: 'افتح تذكرة جديدة',
        },
      },
    ],
  },
  {
    version: '2.4.0',
    date: '2026-11-29',
    title: { en: 'Teams, lighter and quicker', ar: 'فرق أخف وأسرع' },
    items: [
      {
        en: 'Hamesh now keeps one live connection for your account instead of one for every team. Teams feel lighter whether you are in three of them or thirty, and your notes arrive just as quickly.',
        ar: 'يفتح هامش اتصالًا واحدًا لحسابك بدل اتصال لكل فريق. أصبحت الفرق أخف سواء كنت في ثلاثة أو ثلاثين، وتصلك الملاحظات بالسرعة نفسها.',
      },
      {
        en: 'A team you have just made starts bringing you its notes straight away, instead of waiting for the next check.',
        ar: 'الفريق الذي أنشأته الآن يبدأ في جلب ملاحظاته فورًا، بدل انتظار المراجعة التالية.',
      },
      {
        en: 'When you leave a team or are removed from one, its notes leave this device at once, and your other teams carry on uninterrupted.',
        ar: 'حين تترك فريقًا أو تُرفع منه، تخرج ملاحظاته من هذا الجهاز فورًا، وتكمل بقية فرقك بلا انقطاع.',
      },
      {
        en: 'We fixed a problem that could stop team updates from arriving at all if you signed in before you had any team.',
        ar: 'أصلحنا مشكلة كانت تمنع وصول تحديثات الفرق نهائيًا إن سجّلت دخولك قبل أن يكون لديك أي فريق.',
      },
    ],
  },
  {
    version: '2.3.2',
    date: '2026-11-27',
    title: { en: 'Improvements and fixes', ar: 'تحسينات وإصلاحات' },
    items: [
      {
        en: 'We fixed some issues that could appear while writing and saving notes.',
        ar: 'أصلحنا بعض المشكلات التي كانت تظهر أحيانًا أثناء كتابة الملاحظات وحفظها.',
      },
      {
        en: 'We improved performance, so Hamesh feels lighter and more responsive, especially in teams.',
        ar: 'حسّنّا الأداء، فأصبح هامش أخف وأسرع استجابة، خاصةً في الفرق.',
      },
      {
        en: 'Team notifications are more accurate, so they reach you only when there is something new for you.',
        ar: 'أصبحت تنبيهات الفرق أكثر دقة، فلا تصلك إلا عند وجود جديد يخصك.',
      },
    ],
  },
  {
    version: '2.3.1',
    date: '2026-11-24',
    title: { en: 'Notes that lost their place', ar: 'ملاحظات فقدت مكانها' },
    items: [
      {
        en: 'When a page changes and a note can no longer find its words or the part of the page it was on, Hamesh tells you, quietly, in the corner of the page. It waits for the page to finish loading and only says so after two visits, so a page that loaded badly once never raises it.',
        ar: 'حين تتغير صفحة ولا تجد ملاحظة كلماتها أو الجزء الذي كانت عليه، يخبرك هامش بهدوء في ركن الصفحة. ينتظر حتى تكتمل الصفحة، ولا يقول ذلك إلا بعد زيارتين، فالصفحة التي لم تُحمَّل جيدًا مرة واحدة لا تُنبّه أبدًا.',
      },
      {
        en: 'Put it back: select the new words, or click the part of the page it belongs to. The note keeps its words, folder and pin. Or keep it without a place: it stays with the page, in its corner, and in your Library.',
        ar: 'أعِدها لمكانها: حدّد الكلمات الجديدة، أو اضغط على الجزء الذي تخصه. تحتفظ الملاحظة بكلامها وفولدرها وتثبيتها. أو أبقِها بلا مكان: تبقى مع الصفحة في ركنها، وفي مكتبتك.',
      },
      {
        en: 'On a team’s note, everyone sees when it lost its place, and the one who shared it can put it back.',
        ar: 'وفي ملاحظة الفريق، يرى الجميع أنها فقدت مكانها، ومن شاركها يمكنه إعادتها لمكانها.',
      },
      {
        en: 'In the Library, “Lost their place” shows only those notes. Exported notes say when they’re no longer found on their page.',
        ar: 'في المكتبة، يعرض «فقدت مكانها» تلك الملاحظات وحدها. والملاحظات المصدّرة تقول إن لم تعد موجودة في صفحتها.',
      },
    ],
  },
  {
    version: '2.3.0',
    date: '2026-11-20',
    title: { en: 'Take your notes to Obsidian and Notion', ar: 'خذ ملاحظاتك إلى Obsidian وNotion' },
    items: [
      {
        en: 'Export a page, a folder or all your notes as Markdown for Obsidian or Notion. Each page keeps its notes in order, with a map of the page or a timeline of the video.',
        ar: 'صدّر صفحة أو فولدرًا أو كل ملاحظاتك كـ Markdown إلى Obsidian أو Notion. تبقى ملاحظات كل صفحة بترتيبها، مع خريطة للصفحة أو خط زمني للفيديو.',
      },
      {
        en: 'Hamesh picks a layout for each folder and site: notes, a glossary for words and their meaning, a timeline, or a checklist. Change it and see your own notes in it before you export.',
        ar: 'يختار هامش طريقة عرض لكل فولدر وموقع: ملاحظات، أو قاموس للكلمات ومعانيها، أو خط زمني، أو قائمة مهام. غيّرها وشاهد ملاحظاتك بها قبل التصدير.',
      },
      {
        en: 'Copy a page’s notes straight from any note’s menu, ready to paste.',
        ar: 'انسخ ملاحظات صفحة مباشرة من قائمة أي ملاحظة، جاهزة للصق.',
      },
    ],
  },
  {
    version: '2.2.1',
    date: '2026-11-17',
    title: { en: 'Security updates', ar: 'تحديثات أمان' },
    items: [
      {
        en: 'The tools Hamesh is built with were updated to fix known security issues. Nothing changes in how you use Hamesh.',
        ar: 'حُدّثت الأدوات التي يُبنى بها هامش لإصلاح ثغرات أمنية معروفة. لا يتغير شيء في طريقة استخدامك لهامش.',
      },
    ],
  },
  {
    version: '2.2.0',
    date: '2026-11-17',
    title: { en: 'Easier to join a team', ar: 'الانضمام إلى فريق أسهل' },
    items: [
      {
        en: 'Open an invitation link and Hamesh shows you the team it’s for, ready to join.',
        ar: 'افتح رابط الدعوة، فيعرض لك هامش الفريق الذي يدعوك إليه، جاهزًا للانضمام.',
      },
      {
        en: 'When you invite someone, they get the invitation by email, in Arabic and English. If it couldn’t be sent, Hamesh tells you, and the link is still there to copy.',
        ar: 'حين تدعو أحدًا تصله الدعوة بالبريد، بالعربية والإنجليزية. وإن تعذّر إرسالها يخبرك هامش بذلك، ويبقى الرابط جاهزًا للنسخ.',
      },
      {
        en: 'You can now help us see which features are useful: Hamesh can share how many times each one is used, only if you say yes. Settings → Help improve Hamesh.',
        ar: 'يمكنك الآن أن تساعدنا في معرفة الميزات المفيدة: يشارك هامش عدد مرات استخدام كل ميزة، فقط إن وافقت. الإعدادات ← ساعد في تحسين هامش.',
      },
    ],
  },
  {
    version: '2.1.0',
    date: '2026-11-03',
    title: { en: 'Teams that keep up with you', ar: 'فرق تواكبك أولًا بأول' },
    items: [
      {
        en: 'A team’s page now lists its notes. Search them, edit them, file them and share yours, all from there.',
        ar: 'صفحة الفريق تعرض ملاحظاته الآن. ابحث فيها وعدّلها ورتّبها وشارك ملاحظاتك، كل ذلك من مكان واحد.',
      },
      {
        en: 'No more refreshing: what your teammates write shows up as they write it, and a reload keeps you where you were.',
        ar: 'لا حاجة إلى التحديث بعد الآن: يظهر ما يكتبه زملاؤك فور كتابته، وإعادة تحميل الصفحة تبقيك حيث كنت.',
      },
      {
        en: 'New here? A short guide walks you through your first notes, and is always in the sidebar.',
        ar: 'جديد هنا؟ دليل قصير يرشدك إلى ملاحظاتك الأولى، وتجده دائمًا في القائمة الجانبية.',
      },
      {
        en: 'Two teams or folders can’t quietly share a name any more: Hamesh tells you, and offers the next free one.',
        ar: 'لن يحمل فريقان أو فولدران الاسم نفسه دون أن تعرف: ينبّهك هامش ويقترح اسمًا متاحًا.',
      },
      {
        en: 'Now and then, a short note at the top of the Library tells you what’s new. Close it, or turn it off in Settings.',
        ar: 'من حين لآخر، تنبيه قصير أعلى المكتبة يخبرك بالجديد. أغلقه، أو أوقفه من الإعدادات.',
      },
      {
        en: 'Hamesh has a new icon in your toolbar, and the Library remembers how you like to read it.',
        ar: 'لهامش أيقونة جديدة في شريط الأدوات، والمكتبة تتذكر طريقة العرض التي تفضّلها.',
      },
    ],
  },
  {
    version: '2.0.3',
    date: '2026-10-19',
    title: { en: 'Teams starts free', ar: 'الفرق تبدأ مجانًا' },
    items: [
      {
        en: 'When you sign in to Teams, you’re on the free plan right away: one team of your own, renewed every month, with nothing to pay.',
        ar: 'حين تسجّل الدخول إلى الفرق تصبح على الخطة المجانية فورًا: فريق خاص بك، يتجدد كل شهر، بلا أي دفع.',
      },
      {
        en: 'Need more teams? Choose a paid plan in Settings → Plan. It starts as soon as your payment is approved, and you go back to the free plan when it ends.',
        ar: 'تحتاج فرقًا أكثر؟ اختر خطة مدفوعة من الإعدادات ← الخطة. تبدأ فور قبول دفعتك، وتعود إلى المجانية حين تنتهي.',
      },
    ],
  },
  {
    version: '2.0.2',
    date: '2026-10-10',
    title: { en: 'A nicer folder list', ar: 'قائمة مجلدات أجمل' },
    items: [
      {
        en: 'Choosing a folder or a team now opens a list in Hamesh\u2019s own style: it follows the dark theme, shows folders inside folders set in, and is never cut off by the card on any page.',
        ar: 'اختيار المجلد أو الفريق صار يفتح قائمة بتصميم هامش: تتبع الوضع الداكن، وتُظهر المجلدات داخل المجلدات متداخلة، ولا تُقصّ داخل البطاقة في أي صفحة.',
      },
      {
        en: 'You can work it from the keyboard: arrows to move, Enter to choose, Escape to close.',
        ar: 'ويمكنك استخدامها بلوحة المفاتيح: الأسهم للتنقل، وEnter للاختيار، وEscape للإغلاق.',
      },
    ],
  },
  {
    version: '2.0.1',
    date: '2026-10-03',
    title: { en: 'Choose your plan', ar: 'اختر خطتك' },
    items: [
      {
        en: 'Settings → Teams → Plan now shows every plan on offer: what each is for, what it allows, and its price. Your current plan is marked.',
        ar: 'الإعدادات ← الفرق ← الاشتراك تعرض الآن كل الخطط المتاحة: لمن كل خطة، وما تتيحه، وسعرها. وخطتك الحالية عليها علامة.',
      },
      {
        en: 'When a plan is on offer for a limited time, you see the old price, how much is off, and until when.',
        ar: 'وحين يكون على خطة خصم لفترة محدودة، ترى السعر القديم، وقيمة الخصم، وحتى متى يستمر.',
      },
      {
        en: 'Pay from any mobile wallet beside InstaPay: Vodafone Cash, Etisalat Cash, Orange Cash or WE Pay.',
        ar: 'ادفع من أي محفظة إلكترونية بجانب إنستا باي: فودافون كاش أو اتصالات كاش أو أورنج كاش أو وي باي.',
      },
    ],
  },
  {
    version: '2.0.0',
    date: '2026-10-01',
    title: { en: 'Hamesh Teams', ar: 'فرق هامش' },
    items: [
      {
        en: 'Hamesh Teams: share notes with your team, and talk about them right on the page. Optional, and off until you turn it on from Settings → Teams. Your personal notes still never leave your device.',
        ar: 'فرق هامش: شارك ملاحظاتك مع فريقك، وتناقشوا فيها على الصفحة نفسها. ميزة اختيارية ومتوقفة حتى تفعّلها من الإعدادات ← الفرق. وملاحظاتك الشخصية ما زالت لا تغادر جهازك أبدًا.',
      },
      {
        en: 'A shared note shows its author’s face on the page. Open it to read the discussion and reply, or open the whole conversation in the side panel beside the page.',
        ar: 'الملحوظة المشتركة تظهر على الصفحة بصورة كاتبها. افتحها لتقرأ النقاش وترد، أو افتح المحادثة كاملة في اللوحة الجانبية بجانب الصفحة.',
      },
      {
        en: 'Write a note straight into a team, or drop one from your notes onto a team’s folder in the Library. Name people with @, and find where you were named in Mentions.',
        ar: 'اكتب ملحوظتك مباشرة في فريق، أو اسحب ملاحظة من ملاحظاتك إلى مجلد الفريق في المكتبة. اذكر الأشخاص بـ @، وتجد ما ذُكرت فيه في «الإشارات».',
      },
      {
        en: 'Every note has a menu: open it in the Notes Library, copy its words, or delete it. The Library opens right on the note.',
        ar: 'لكل ملاحظة قائمة: افتحها في مكتبة الملاحظات، أو انسخ نصها، أو احذفها. وتفتح المكتبة على الملاحظة نفسها مباشرة.',
      },
      {
        en: 'The popup, the Notes Library, Settings and the notes on the page now share one design: the same buttons, the same text sizes, the same way of answering your clicks.',
        ar: 'النافذة المنبثقة ومكتبة الملاحظات والإعدادات والملاحظات على الصفحة أصبحت بتصميم واحد: نفس الأزرار، ونفس أحجام النصوص، ونفس الاستجابة لنقراتك.',
      },
      {
        en: 'Settings is a stack of cards, and What’s New opens on what you have not read yet.',
        ar: 'الإعدادات أصبحت بطاقات مرتبة، وصفحة «ما الجديد» تفتح على ما لم تقرأه بعد.',
      },
      {
        en: 'Small buttons are easier to hit, and on a page Hamesh cannot work on, the popup says what to do.',
        ar: 'الأزرار الصغيرة أسهل في الضغط، وعلى الصفحات التي لا يعمل عليها هامش تخبرك النافذة المنبثقة بما يمكنك فعله.',
      },
      {
        en: 'Times in Arabic read naturally: «منذ ساعتين», «منذ 5 ساعات».',
        ar: 'الأوقات بالعربية تُقرأ بشكل طبيعي: «منذ ساعتين»، «منذ 5 ساعات».',
      },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-09-26',
    title: { en: 'Write first, file as you go', ar: 'اكتب أولًا، ورتّب وأنت تكتب' },
    items: [
      {
        en: 'Choose a folder right in the note you are writing. Star it to make it the default for this page, or for every page, and new notes will start there.',
        ar: 'اختر الفولدر من داخل الملاحظة وأنت تكتبها. ميّزه بنجمة ليصبح الافتراضي لهذه الصفحة أو لكل الصفحات، فتبدأ ملاحظاتك الجديدة فيه.',
      },
      {
        en: 'No folders yet? Create one from the note itself, without leaving what you are writing. A folder is never required.',
        ar: 'ليس لديك فولدرات بعد؟ أنشئ واحدًا من الملاحظة نفسها دون أن تترك ما تكتبه. والفولدر ليس شرطًا أبدًا.',
      },
      {
        en: 'A stray click on the page no longer throws your draft away. Close the note with Cancel, Escape, or a double click outside it.',
        ar: 'نقرة عابرة على الصفحة لم تعد تضيّع ما كتبته. أغلق الملاحظة بزر الإلغاء، أو Esc، أو بنقرتين خارجها.',
      },
      {
        en: 'The video waits while you write about it: it pauses when you open a video note and plays again when you save or close it, on YouTube and other players alike.',
        ar: 'الفيديو ينتظرك وأنت تكتب عنه: يتوقف عند فتح ملاحظة الفيديو، ويعود للتشغيل عند الحفظ أو الإغلاق، على يوتيوب وغيره من المشغّلات.',
      },
      {
        en: 'Long notes can be read in full in the Notes Library with Show more, without losing your place in the list.',
        ar: 'اقرأ الملاحظات الطويلة كاملة في مكتبة الملاحظات من «عرض المزيد»، دون أن تفقد مكانك في القائمة.',
      },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-08-21',
    title: { en: 'Notes on the words themselves', ar: 'ملاحظات على الكلمات نفسها' },
    items: [
      {
        en: 'Select any text on a page and a small Hamesh mark appears beside it. Click it, write a note, and those exact words stay highlighted.',
        ar: 'حدّد أي نص في الصفحة فتظهر بجانبه علامة هامش صغيرة. انقرها واكتب ملاحظتك، فتبقى تلك الكلمات بالذات مظلَّلة.',
      },
      {
        en: 'Hover the highlighted words to see the note again; click to open it. Selecting text still just selects text — nothing opens unless you ask it to.',
        ar: 'مرّر المؤشر على الكلمات المظلَّلة لترى ملاحظتك، وانقرها لفتحها. وتحديد النص يبقى مجرّد تحديد — لا يُفتح شيء إلا إذا طلبته.',
      },
      {
        en: 'Hamesh finds the same words again on your next visit, even after the page changes. When it cannot be certain which words were yours, it highlights none of them rather than the wrong ones — the note itself is never lost.',
        ar: 'يعثر هامش على الكلمات نفسها عند زيارتك التالية، حتى بعد تغيّر الصفحة. وإن لم يتأكّد أيّها كانت كلماتك، فلا يظلّل شيئًا بدل أن يظلّل الخطأ — والملاحظة نفسها لا تضيع أبدًا.',
      },
      {
        en: 'Back up everything: Settings → Backup saves all your notes and folders to a file on your device, and restores from one. Importing never deletes anything you already have.',
        ar: 'انسخ كل شيء احتياطيًا: من الإعدادات ← النسخ الاحتياطي احفظ ملاحظاتك وفولدراتك في ملف على جهازك، واستعدها منه. والاستيراد لا يحذف أبدًا شيئًا لديك.',
      },
      {
        en: 'This page — What\u2019s New — is itself new, and Settings rows now carry icons so a setting can be found at a glance.',
        ar: 'وهذه الصفحة — ما الجديد — جديدة بذاتها، وصارت صفوف الإعدادات تحمل أيقونات ليسهل العثور على الإعداد بنظرة.',
      },
    ],
  },
  {
    version: '1.2.3',
    date: '2026-08-13',
    title: { en: 'Custom video players', ar: 'مشغّلات الفيديو المخصّصة' },
    items: [
      {
        en: "Video-note markers can now sit on a site's own video timeline, not just YouTube's, for players that opt in.",
        ar: 'صارت علامات ملاحظات الفيديو تظهر على شريط تقدّم المشغّل نفسه، لا على شريط هامش البديل، في المشغّلات التي تدعم ذلك.',
      },
      {
        en: "On those players the markers now appear and fade together with the player's own controls.",
        ar: 'وفي تلك المشغّلات صارت العلامات تظهر وتختفي مع أدوات تحكّم المشغّل نفسها.',
      },
    ],
  },
  {
    version: '1.2.1',
    date: '2026-08-01',
    title: { en: 'Fixes', ar: 'إصلاحات' },
    items: [
      {
        en: 'The note box now takes your typing the moment it opens — no need to click into it first.',
        ar: 'صار صندوق الملاحظة يستقبل الكتابة فور فتحه، دون الحاجة إلى النقر بداخله أولًا.',
      },
      {
        en: "Sites with no cached icon now show Hamesh's own globe mark instead of Chrome's gray placeholder.",
        ar: 'المواقع التي لا أيقونة محفوظة لها صارت تعرض علامة هامش بدل الأيقونة الرمادية الافتراضية.',
      },
      {
        en: 'The keyboard shortcuts could stop working silently. They now run inside the page itself, so they keep working.',
        ar: 'كانت اختصارات لوحة المفاتيح تتوقّف أحيانًا دون سبب ظاهر. صارت تعمل داخل الصفحة نفسها، فلم تعد تتوقّف.',
      },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-08-01',
    title: { en: 'Note actions in the Library', ar: 'إجراءات الملاحظات في المكتبة' },
    items: [
      {
        en: 'Pin, edit, or delete a note straight from the Notes Library, without opening its page.',
        ar: 'يمكنك تثبيت ملاحظة أو تعديلها أو حذفها من مكتبة الملاحظات مباشرةً، دون فتح صفحتها.',
      },
      {
        en: 'The move-to-folder list now marks the folder a note is already in, and the menu stays fully on screen near an edge.',
        ar: 'صارت قائمة النقل إلى فولدر تُعلّم الفولدر الموجودة فيه الملاحظة، وصارت القائمة تظهر كاملة قرب حواف الشاشة.',
      },
      {
        en: 'A folder holding both notes and sub-folders now collapses completely.',
        ar: 'صار الفولدر الذي يحتوي ملاحظات وفولدرات فرعية معًا ينطوي بالكامل.',
      },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-08-01',
    title: { en: 'Video notes and folders', ar: 'ملاحظات الفيديو والفولدرات' },
    items: [
      {
        en: 'Press Alt+V to note the exact moment you are watching. Saved moments appear as markers on the timeline.',
        ar: 'اضغط Alt+V لتدوين اللحظة التي تشاهدها. تظهر اللحظات المحفوظة كعلامات على شريط الفيديو.',
      },
      {
        en: 'Clicking a marker jumps to that moment and opens the note — playback is never interrupted or started for you.',
        ar: 'النقر على علامة ينقلك إلى تلك اللحظة ويفتح الملاحظة، دون أن يقاطع التشغيل أو يبدأه من تلقاء نفسه.',
      },
      {
        en: 'Organize notes into folders of your own, nested as deeply as you like, by menu or by dragging a note onto a folder.',
        ar: 'رتّب ملاحظاتك في فولدرات خاصة بك، متداخلة كما تشاء، عبر القائمة أو بسحب الملاحظة إلى الفولدر.',
      },
      {
        en: 'Deleting a folder never deletes its notes — they simply become unfiled.',
        ar: 'حذف الفولدر لا يحذف ملاحظاته أبدًا، بل تصير بلا فولدر فحسب.',
      },
      {
        en: 'Settings moved into the Notes Library as a page of its own, with a Shortcuts section.',
        ar: 'انتقلت الإعدادات إلى مكتبة الملاحظات كصفحة مستقلّة، مع قسم للاختصارات.',
      },
    ],
  },
  {
    version: '1.0.0',
    date: '2026-07-14',
    title: { en: 'The Notes Library', ar: 'مكتبة الملاحظات' },
    items: [
      {
        en: 'A page of its own listing every note you have made, grouped by website.',
        ar: 'صفحة مستقلّة تعرض كل ملاحظاتك مرتّبةً حسب الموقع.',
      },
      {
        en: 'Search your notes, sort the sites, and pick up where you left off from the Continue section.',
        ar: 'ابحث في ملاحظاتك، ورتّب المواقع، وتابع من حيث توقّفت عبر قسم "تابع".',
      },
      {
        en: 'Opening a note from the Library takes you to its page and scrolls straight to it.',
        ar: 'فتح ملاحظة من المكتبة ينقلك إلى صفحتها ويمرّر إليها مباشرةً.',
      },
    ],
  },
  {
    version: '0.2.0',
    date: '2026-07-10',
    title: { en: 'Language and appearance', ar: 'اللغة والمظهر' },
    items: [
      {
        en: 'Choose English or Arabic for Hamesh itself. The choice applies immediately, in every open tab.',
        ar: 'اختر الإنجليزية أو العربية لواجهة هامش. يُطبَّق الاختيار فورًا في كل التبويبات المفتوحة.',
      },
      {
        en: "Choose Light, Dark, or Match website — which follows each page's own background, as before.",
        ar: 'اختر المظهر الفاتح أو الداكن أو مطابقة الموقع، التي تتبع خلفية كل صفحة كما كان الحال.',
      },
      {
        en: 'Hamesh arrived on the Chrome Web Store.',
        ar: 'صار هامش متاحًا على متجر Chrome.',
      },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-07-08',
    title: { en: 'The first Hamesh', ar: 'هامش الأولى' },
    items: [
      {
        en: 'Press Alt+H, pick anything on a page, and leave a note on it. It comes back when you do.',
        ar: 'اضغط Alt+H، واختر أي عنصر في الصفحة، واترك عليه ملاحظة. ستجدها في مكانها عند عودتك.',
      },
      {
        en: 'Everything stays on your own device. Hamesh sends nothing anywhere.',
        ar: 'كل شيء يبقى على جهازك. لا يرسل هامش أي شيء إلى أي مكان.',
      },
    ],
  },
];

/** The version the notes above describe as the newest. */
export function getLatestReleaseVersion(): string {
  return RELEASE_NOTES[0]?.version ?? '0.0.0';
}

/** Picks one language out of a bilingual entry. */
export function localizeReleaseNote(
  item: { en: string; ar: string },
  lang: SupportedLanguage,
): string {
  return lang === 'ar' ? item.ar : item.en;
}

/**
 * Compares two `MAJOR.MINOR.PATCH` strings numerically: negative when `a` is
 * older, positive when newer, `0` when equal. String comparison would get
 * "1.10.0" vs "1.9.0" backwards, which is exactly the case that would make
 * an update silently fail to announce itself.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (value: string): number[] =>
    value
      .split('.')
      .slice(0, 3)
      .map((part) => Number.parseInt(part, 10))
      .map((part) => (Number.isFinite(part) ? part : 0));
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Every release newer than `since`, newest first. `null` (nothing seen yet)
 * yields the whole history — the honest answer for someone who has never
 * opened this page, rather than an empty "nothing new".
 */
export function releasesSince(since: string | null): ReleaseNote[] {
  if (!since) return [...RELEASE_NOTES];
  return RELEASE_NOTES.filter((release) => compareVersions(release.version, since) > 0);
}

/** Whether the What's New page has something the user hasn't seen yet. */
export function hasUnseenReleases(lastSeenVersion: string | null): boolean {
  return releasesSince(lastSeenVersion).length > 0;
}

/**
 * Whether a just-completed extension install/update should open What's New.
 *
 * Only a real version-to-version update qualifies. A first install doesn't
 * (there is no "what's new" for someone with no old version to compare to,
 * and opening a changelog uninvited is a poor first impression), and neither
 * does a browser restart or a developer reload of the same version — Chrome
 * reports those through the same listener.
 *
 * Kept as a pure function so the decision is unit-testable; `onInstalled`
 * itself can't be driven from a test.
 */
export function shouldAnnounceUpdate(
  reason: string,
  previousVersion: string | undefined,
  currentVersion: string,
): boolean {
  if (reason !== 'update') return false;
  if (!previousVersion) return false;
  if (compareVersions(currentVersion, previousVersion) <= 0) return false;
  return releasesSince(previousVersion).length > 0;
}
