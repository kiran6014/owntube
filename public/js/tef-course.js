// The course playlist of the TEF plan: which videos make one lesson, and what to
// learn in it. The points below are written from the lesson titles of the NLF
// "Road to A1" course (its videos cannot be read from here), so they say what
// such a lesson is about, not every word of it.
export const ROAD_TO_A1 = 'PL8zlR8aXkW8E2RNQbZvLdprSzhvgBfmax';
/** The homework of Unité 1, Lesson 3: finished before the plan began. */
export const DONE_BEFORE = 'EZDMdsOCNEw';

const GOALS = {
  eyAT9YDGFnA: ['Say what and where you study: j’étudie à Lille', 'Verbs in -er with je, tu, il, elle', 'à + city'],
  kpnIlRjNdPk: ['Ask with quel, quelle: quel est ton numéro ?', 'Say and understand phone numbers, two digits at a time', 'Numbers up to 100'],
  nhne4CiTJbw: ['ils and elles: ils sont, ils ont, ils parlent', 'Nationalities, masculine, feminine and plural: français, française, françaises', 'Ask and answer: ils sont français ?'],
  O9SsVEvuPak: ['Describe a part of a town: il y a, c’est', 'Places in a town, with un, une, des', 'Simple adjectives: vieux, petit, grand, beau'],
  eHlZUDg90O0: ['Words for a station: le train, le billet, le quai', 'Ask where something is: où est… ?', 'Say where: devant, derrière, à côté de, à gauche, à droite'],
  '4XVff8saoCM': ['Say where you live: j’habite à Paris', 'Rooms and kinds of homes', 'à, en, au + city or country'],
  Pyqhn68ROxk: ['Family words: père, mère, frère, sœur…', 'mon, ma, mes, ton, ta, tes, son, sa, ses', 'Introduce your family in 5 sentences'],
  CXmdiOG_WbU: ['Jobs, masculine and feminine: fleuriste, vendeur, vendeuse', 'Say your job without an article: je suis fleuriste', 'Ask: qu’est-ce que tu fais dans la vie ?'],
  zWqirBn4Ih0: ['Describe someone you love: look and character', 'Adjectives: gentil, gentille; drôle; beau, belle', 'il est or c’est'],
  fw0wTgn_CDs: ['Fruit, vegetables and other food at the market', 'du, de la, des: some', 'Ask the price: c’est combien ?'],
  '0nfvszCyerI': ['Be polite in a shop: je voudrais… s’il vous plaît', 'Words of the bakery', 'Play the whole dialogue: greet, ask, pay, say goodbye'],
  'zMYi-vedT2E': ['Verbs manger, boire, prendre', 'Quantities: un kilo de, un peu de, beaucoup de', 'on for “we”: on mange quoi ?'],
  'tXs1LS-BZ4E': ['Names of French dishes and what is in them', 'Say what you like: j’adore, j’aime bien, je n’aime pas', 'pas de after a negative'],
  'PbEY-cZUeP8': ['Order in a restaurant, from the table to the bill', 'Read a menu: entrée, plat, dessert', 'Je vais prendre…, l’addition s’il vous plaît'],
  '-6psIG3zQMU': ['Talk about habits: toujours, souvent, parfois, jamais', 'Meals and times of the day', 'Compare French habits with yours'],
  UIl1pLLsxqw: ['Describe a city: mountains, river, buildings', 'il y a, il n’y a pas de', 'Say what you can do there'],
  Zmpea6IlKE8: ['The new words of this chapter about the city', 'Three rules or patterns the teacher shows', 'One dialogue, repeated until it is fluent'],
  Q9kW05kufvI: ['Countries and languages: le Luxembourg', 'au, en, aux + country', 'Compare two places'],
  q5c9vLm6Pso: ['Verb aller, all persons', 'au, à la, à l’, aux', 'Ask and answer: tu vas où ? je vais au cinéma'],
  '5jiOWV5myEg': ['Take the metro: la ligne, la station, changer', 'Ask for the way and understand the answer', 'Transport: en métro, en bus, à pied'],
  Dtv2egUgGDw: ['Describe a faraway place: nature and climate', 'Repeat aller and the countries', 'Tell where you want to travel, and why'],
  I_Wra_52qmA: ['The weather: il fait froid, il pleut, il neige', 'Seasons and months', 'Warm clothes: un manteau, une écharpe'],
  aB8NPOfddaM: ['Buy and sell clothes: size, colour, price', 'Clothes and colours', 'ce, cet, cette, ces'],
  PSUBF2MwazE: ['In a second-hand shop: ask, try on, decide', 'trop, assez, très', 'ça me va, c’est trop petit'],
  aosk07CMW20: ['Accessories: un sac, une ceinture, des lunettes', 'Say what someone wears: il porte…', 'Adjectives after the noun'],
  'x7qYD6zg--k': ['Words for devices: un ordinateur, un portable', 'Say what you use them for: pour + infinitive', 'Simple problems: ça ne marche pas'],
  qWRxi_RGJoA: ['Describe formal clothes and the occasion', 'Repeat colours, sizes and ce, cette', 'Give an opinion on clothes'],
  nfuPmcQOPpc: ['Verbs with se: je me lève, tu te lèves', 'Your morning in the right order', 'The negative: je ne me lève pas tôt'],
  O0vzwiEB1qk: ['je veux, je peux, je dois, all persons', 'Verb + infinitive: je dois partir', 'Accept and refuse an invitation'],
  QlSHjwXk8bs: ['Go out: fix a time and a place', 'Ask for and say the time', 'Invite: tu veux venir au concert ?'],
  bqkLrtyKH3I: ['At the police station: say what happened, simply', 'Describe an object you lost', 'Answer questions about yourself'],
  wYshWROOzZE: ['Describe a person: hair, eyes, height', 'avoir or être: il a les cheveux bruns, il est grand', 'Guess who: describe someone you know'],
  '33QqE762tTc': ['French comics and their heroes', 'Describe a character: look and personality', 'Say what you like to read, and why'],
  '7rHMqnsLdAU': ['The past with avoir: j’ai mangé, tu as mangé…', 'Participles in -é, -i and -u; fait, pris, mis', 'Tell three things you did yesterday'],
  cIvhqhA1mTA: ['The past with être: je suis allé, elle est partie', 'The ending agrees after être: allé, allée, allés, allées', 'The negative: je n’ai pas mangé, je ne suis pas allé'],
  lDyvZHGsTzc: ['Rules: il faut, on doit, on peut', 'What is not allowed: il est interdit de + infinitive', 'Say five rules of your home or your work'],
  JoqyUK23iSI: ['le, la, l’, les in place of a noun: je le vois, je la prends', 'The pronoun stands before the verb', 'The negative: je ne le vois pas'],
  nQhqfVjGigA: ['Words for moving house: boxes, a truck, the keys', 'Rooms and furniture', 'Say where things go: dans, sur, sous, à côté de'],
  Zkbf2_3WT_w: ['Tell what happened, in the past', 'Order: d’abord, ensuite, après, enfin', 'Use le, la, les for the things you moved'],
  'WG-VcklHJCo': ['Parts of the body', 'j’ai mal à la tête, au dos, aux pieds', 'Say how you feel: je suis malade, j’ai de la fièvre'],
  IiNkWRThDEg: ['Tell the doctor your symptoms, and since when: depuis', 'Understand the questions and the advice', 'Play the whole visit, both persons'],
  'Tn_-TaxpqEI': ['Ask for medicine: je voudrais quelque chose pour…', 'How often to take it: trois fois par jour, avant le repas', 'Understand a prescription'],
  kYSv12Yqi9o: ['Sports: faire du, de la, de l’; jouer au', 'Simple instructions: levez, pliez, respirez', 'Say how often you do sport'],
  A9LmEf0AXac: ['Healthy food, and what to avoid', 'trop de, assez de, peu de, beaucoup de', 'Say what you eat on a normal day'],
  D6BhaX6Vd3k: ['Give advice: tu devrais, vous devriez + infinitive', 'The imperative: mange, dors, bois; ne fume pas', 'Give a friend five pieces of advice'],
  '4A9IFEZOAJY': ['Holidays: where, when, with whom', 'Places: à la mer, à la montagne, à la campagne', 'Say what you do there, and what you did last time'],
  PphxLIExi5o: ['Book a room: dates, persons, price', 'Words of the hotel: la clé, la réception, le petit déjeuner', 'Report a problem: il n’y a pas de…, … ne marche pas'],
  v0uNBzgVv9Y: ['Buy a ticket: un aller simple, un aller-retour', 'Times, platforms and delays', 'Understand a station announcement'],
  TO4D3HMJKkY: ['Words for art and for nature', 'Describe a place or a picture', 'Give an opinion: je trouve que, à mon avis'],
  ZRrvuJjuatY: ['The imparfait: j’étais, j’avais, il faisait', 'Habits: quand j’étais petit, je jouais…', 'Descriptions in the past: weather, people, places'],
  Yhfimked8pU: ['Tell a trip with both past tenses', 'Event or background: il pleuvait, puis nous sommes partis', 'Words of time: hier, l’année dernière, il y a'],
  lRWat7O9hrQ: ['School subjects and diplomas', 'Say what you studied, where and when', 'Ask someone about their studies'],
  'vFeWH7zur_Y': ['Describe a university: buildings, courses, students', 'A student’s day, with the times', 'Compare it with a school you know'],
  NTdMBpeATHM: ['A year off between two studies: l’année de césure', 'Plans: je vais, je voudrais, j’ai envie de + infinitive', 'Give reasons: parce que, pour'],
  EOEwyzDif5U: ['Jobs, masculine and feminine', 'What people do in their job', 'Say what you would like to do: j’aimerais devenir…'],
  S2alNfQlBmY: ['Words of the office: colleagues, meetings, tasks', 'Say who does what in a company', 'Write a short message to a colleague'],
};

/** Chapters that need two days, their homework included: the minute of the video to stop at on the first day. */
const TWO_DAYS = { fw0wTgn_CDs: 45, 'zMYi-vedT2E': 55, UIl1pLLsxqw: 45, Zmpea6IlKE8: 50 };
export const stopAt = (lesson) => TWO_DAYS[lesson.main.youtubeId] || 0;

const HOMEWORK = /homework|devoirs/i;
const PRACTICE = /sentences/i;
const EXAM = /examen/i;
const CHAPTER = /(?:lesson|leçon|chapitre|chap\.?)\s*\d/i;

/**
 * The course cut into lessons: a chapter with its homework (an exam with its
 * practice sentences) is one, and the short introductions go with the lesson
 * after them. In a playlist without numbered chapters each video is a lesson.
 * → [{ id, main, before: [], homework: [], exam }], id = the main video's id.
 */
export function courseLessons(videos) {
  if (!videos.some((v) => CHAPTER.test(v.title))) return videos.map((v) => ({ id: v.id, main: v, before: [], homework: [], exam: false }));
  const out = [];
  let before = [];
  for (const v of videos) {
    const last = out.at(-1);
    if (last && (HOMEWORK.test(v.title) || (PRACTICE.test(v.title) && !CHAPTER.test(v.title)))) last.homework.push(v);
    else if (CHAPTER.test(v.title) || EXAM.test(v.title)) {
      out.push({ id: v.id, main: v, before, homework: [], exam: EXAM.test(v.title) });
      before = [];
    } else before.push(v);
  }
  if (before.length) out.push({ id: before[0].id, main: before[0], before: [], homework: before.slice(1), exam: false });
  return out;
}

/** "Learning French for Beginners - Unité 1, Lesson 4 : J'étudie à Lille" → "Unité 1, Lesson 4 : J'étudie à Lille". */
export const lessonName = (title) => {
  const m = /(?:unité\s*\d|(?:lesson|leçon|chapitre|chap\.?)\s*\d).*/i.exec(title);
  return m ? m[0] : title;
};

/** "Unité 7, Chap. 3 : Le règlement" → "7.3", the exam of a unit → "exam 7"; else the name. */
export function lessonNumber(lesson) {
  const unit = /unité\s*(\d+)/i.exec(lesson.main.title)?.[1];
  const chapter = /(?:lesson|leçon|chapitre|chap\.?)\s*(\d+)/i.exec(lesson.main.title)?.[1];
  return unit && chapter ? `${unit}.${chapter}` : unit && lesson.exam ? `exam ${unit}` : lessonName(lesson.main.title);
}

/** What to learn in a lesson: { points, known }. known: written for this very lesson. */
export function goalsOf(lesson) {
  const own = GOALS[lesson.main.youtubeId];
  if (/delf/i.test(lesson.main.title)) return { known: true, points: ['The whole course: do it without your notes, and keep to the time', 'Write down what you got wrong', 'Watch the lessons about it again on the next days'] };
  if (lesson.exam) return { known: true, points: ['Everything of this unit: do it without your notes', 'Write down what you got wrong', 'Watch those parts of the unit again before you go on'] };
  if (own?.length) return { known: true, points: own };
  const about = lessonName(lesson.main.title).split(/\s[:–-]\s/).slice(1).join(' ').trim();
  return { known: false, points: [about ? `The topic: ${about}` : 'The topic of the title', 'The rule the teacher explains, in your own words', '10 new words with their article', 'The dialogue or examples, until you can say them without looking'] };
}
