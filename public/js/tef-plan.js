// The TEF study plan without a screen: which week a day is in, the tasks of a
// day with their minutes, what each is about, the steps of a task and the
// instructions of each step. The server imports it too (lib/tef.js writes a
// day's tasks down when the day starts).
import { isDue, loopsFor } from './test-core.js';
import { courseLessons, lessonName, lessonNumber, stopAt } from './tef-course.js';

export const WEEKS = 17;
export const MIN_PER_LOOP = 2.5; // the five steps of "New loops", for one loop

// ---------- days and weeks ----------
const DAY = 864e5;
const num = (day) => Date.parse(`${day}T00:00:00Z`) / DAY;
export const addDays = (day, n) => new Date((num(day) + n) * DAY).toISOString().slice(0, 10);
/** Monday is 0, Sunday 6. */
export const weekday = (day) => (num(day) + 3) % 7;
export const mondayOf = (day) => addDays(day, -weekday(day));
/** Week 1 starts on a Monday: this week's, or the next one when you start on a weekend. */
export const weekOne = (start) => (weekday(start) >= 5 ? addDays(mondayOf(start), 7) : mondayOf(start));
/**
 * The week of the plan a day is in; 0 for the days before week 1. `repeats` are
 * Mondays from which the plan is a week further back ("Repeat this week").
 * After the last week, weeks 12 to 16 go round.
 */
export function weekOf(start, day, repeats = []) {
  const one = weekOne(start);
  if (day < one) return 0;
  const n = Math.max(1, Math.floor((num(day) - num(one)) / 7) + 1 - repeats.filter((m) => m <= day).length);
  return n <= WEEKS ? n : 12 + ((n - WEEKS - 1) % 5);
}

// ---------- the 17 weeks ----------
// days: the grammar of Monday to Friday. `kind` says which daily task gets the week's exam practice.
const week = (loops, grammar, kind, output, days, check = '') => ({ loops, grammar, kind, output, days, check });
export const PLAN = [
  week(20, 'Present tense, articles, gender', 'speaking', 'Record 1 minute about yourself', ['être and avoir, all persons', 'Verbs in -er: parler, aimer, habiter', 'un, une, des and le, la, les', 'Masculine or feminine: learn each noun with its article', 'aller, faire, venir, and a review of the week']),
  week(30, 'Questions, negation, near future', 'writing', 'Write a 60-word message to a friend', ['ne … pas, and pas de', 'Questions with est-ce que', 'qui, que, où, quand, comment, pourquoi, combien', 'Near future: je vais + infinitive', 'pouvoir, vouloir, devoir, and a review of the week']),
  week(30, 'Passé composé', 'speaking', 'Tell what you did yesterday, for 2 minutes', ['avoir + past participle in -é', 'Participles in -i and -u, and fait, pris, mis, dit', 'Verbs with être: aller, venir, partir, arriver…', 'Agreement with être; ne … pas around avoir and être', 'hier, la semaine dernière, il y a, and a review of the week']),
  week(30, 'Imparfait, and choosing between the two', 'writing', 'Write an 80-word story about the past', ['Imparfait: endings, and être (j’étais)', 'Habits: quand j’étais petit, je…', 'Descriptions: weather, people, places', 'Passé composé or imparfait: event or background', 'A short story with both, and a review of the week']),
  week(30, 'Pronouns le, la, lui, y, en', 'speaking', 'Speak for 3 minutes without notes', ['le, la, les: I see it, I see them', 'lui, leur: I speak to him, to them', 'y: a place, or à + thing', 'en: a quantity, or de + thing', 'Where the pronoun stands in the sentence, and a review'], 'First check: 80% in Write the French on 20 random loops. If you miss it, practise the missed loops, and go on with the plan.'),
  week(20, 'Simple future, comparisons', 'speaking', 'Speaking A: ask 10 questions about an ad', ['Simple future: regular verbs', 'Simple future: être, avoir, aller, faire, pouvoir', 'plus, moins, aussi … que', 'meilleur and mieux; le plus, le moins', 'quand + future, and a review of the week']),
  week(20, 'Relative pronouns qui, que, où, dont', 'writing', 'Writing A: finish a news story, no time limit', ['qui: the person or thing that does it', 'que: the person or thing it is done to', 'où: place and time', 'dont: with de', 'ce qui, ce que, and a review of the week']),
  week(20, 'Conditional, polite requests', 'reading', 'Reading: 20 questions in 30 minutes', ['Conditional: endings (future stem + imparfait)', 'je voudrais, pourriez-vous, j’aimerais', 'Advice: tu devrais, à ta place je…', 'Making suggestions: on pourrait, si on allait…', 'A polite phone call or email, and a review of the week'], 'A2 check: a 100-word message, 3 minutes of speaking without notes, and a story about last weekend in the past tense. If you miss it, repeat this week.'),
  week(20, 'Linking words: cause, contrast, result', 'writing', 'Writing B: 120 words with 2 arguments', ['Cause: parce que, car, comme, à cause de, grâce à', 'Contrast: mais, pourtant, alors que, malgré', 'Result: donc, alors, c’est pourquoi', 'Order: d’abord, ensuite, de plus, enfin', 'One paragraph with six linking words, and a review']),
  week(20, 'Subjunctive, common uses', 'speaking', 'Speaking B: convince a friend for 4 minutes', ['il faut que + subjunctive: regular verbs', 'être, avoir, aller, faire, pouvoir in the subjunctive', 'vouloir que, préférer que', 'Feelings and doubt: je suis content que, je ne pense pas que', 'pour que, avant que, bien que, and a review']),
  week(20, 'Review of weeks 1 to 10', 'reading', 'Reading: 20 questions in 30 minutes', ['Past tenses: passé composé and imparfait', 'All pronouns', 'Future and conditional', 'Relative pronouns and linking words', 'Subjunctive, and your own list of mistakes'], 'Halfway check: you follow a slow news item at first listen, and 12 of 20 reading questions are right. If not, move 30 minutes a day from new loops to reading and listening.'),
  week(12, 'Pluperfect, reported speech', 'writing', 'Writing A in 25 minutes, 80 words', ['Pluperfect: j’avais fini', 'Three past tenses in one story', 'il a dit que: present to imparfait', 'Reported questions: il a demandé si, ce que', 'Retell a news story, and a review of the week']),
  week(12, 'Si sentences', 'writing', 'Writing B: 200 words, 3 arguments, 45 minutes', ['si + present, future', 'si + imparfait, conditional', 'si + pluperfect, past conditional', 'The three kinds side by side', 'Hypotheses in an argument, and a review of the week']),
  week(12, 'Opinion and concession phrases', 'listening', 'Listening: 40 questions in 40 minutes', ['à mon avis, je trouve que, il me semble que', 'certes … mais, même si, bien que', 'Agreeing and disagreeing politely', 'Giving examples: par exemple, notamment, tel que', 'A full argument with a counter-argument, and a review']),
  week(12, 'Passive, formal style', 'speaking', 'Speaking A and B back to back, 15 minutes', ['Passive: être + participle + par', 'on and se faire instead of the passive', 'Formal letters: opening and closing', 'Nouns from verbs: décider, une décision', 'Formal or familiar: rewrite a text, and a review']),
  week(12, 'Your 10 most frequent mistakes', 'writing', 'Writing A and B in 60 minutes', ['Mistakes 1 and 2 of your list', 'Mistakes 3 and 4', 'Mistakes 5 and 6', 'Mistakes 7 and 8', 'Mistakes 9 and 10']),
  week(0, 'Light review only', 'speaking', 'One easy run of Speaking A and B', ['Verb tenses, 20 minutes', 'Pronouns, 20 minutes', 'Linking words, 20 minutes', 'Your list of mistakes', 'Rest, or your favourite topic'], 'Full mock on Saturday: around 25 of 40 in listening and in reading. Have a tutor rate your writing and speaking: B1 is on track.'),
];
const START_WEEK = { ...PLAN[0], grammar: 'First day', output: 'Record 1 minute about yourself. Keep it: you will compare it at the end of January', kind: 'speaking' };
// What is different while the course runs: it reaches the past tenses only in week 6.
const WITH_COURSE = {
  3: { output: 'Speak about your day and your family, for 2 minutes' },
  4: { output: 'Short messages: invite someone, say you are late' },
  5: { check: 'First check: 80% in Write the French on 20 random loops, and 80% in the course exams of Unités 1 to 5. If you miss it, watch the weak lessons again, and go on with the plan.' },
};
export const planOf = (n, course = false) => (n ? { ...PLAN[n - 1], ...(course ? WITH_COURSE[n] : {}) } : START_WEEK);
const phaseOf = (n) => (n <= 5 ? 1 : n <= 11 ? 2 : 3);

// ---------- the tasks of a day ----------
// Minutes per task, in the order of the day. The first table is used while the
// course playlist has lessons left: the course then teaches the grammar. The
// second is for after the course, or without one.
const BLOCKS = {
  1: [{ review: 20, vocab: 10, course: 90, loops: 45, reading: 20, listening: 15, speaking: 20, writing: 20 }, { review: 30, vocab: 10, loops: 75, grammar: 50, reading: 30, listening: 15, speaking: 20, writing: 10 }],
  2: [{ review: 20, vocab: 10, course: 75, loops: 40, reading: 35, listening: 25, speaking: 20, writing: 15 }, { review: 20, vocab: 10, loops: 45, grammar: 50, reading: 45, listening: 30, speaking: 25, writing: 15 }],
  3: [{ review: 20, vocab: 10, course: 60, loops: 30, reading: 45, listening: 35, speaking: 25, writing: 15 }, { review: 20, vocab: 10, loops: 30, grammar: 35, reading: 50, listening: 45, speaking: 30, writing: 20 }],
  sat: [{ weektest: 50, vocab: 10, course: 90, grammarfix: 45, longread: 60, conversation: 60, corrected: 45 }, { weektest: 80, vocab: 10, grammarfix: 60, longread: 90, conversation: 60, corrected: 60 }],
  sun: [{ exam: 75, corrections: 30, course: 90, podcast: 60, prepare: 60, vocab: 10, light: 35 }, { exam: 120, corrections: 60, podcast: 60, prepare: 60, vocab: 10, light: 50 }],
  mock: [{ mock: 180, vocab: 10, light: 20 }, { mock: 180, vocab: 10, light: 20 }],
};
export const TASKS = {
  review: ['🧪', 'Review'],
  vocab: ['🔤', 'Vocabulary'],
  course: ['🎓', 'Course lesson'],
  loops: ['🔁', 'New loops'],
  grammar: ['✏️', 'Grammar'],
  reading: ['📖', 'Reading'],
  listening: ['🎧', 'French-only listening'],
  speaking: ['🗣', 'Speaking'],
  writing: ['⌨', 'Writing'],
  prepare: ['🧰', 'Prepare the next loops'],
  weektest: ['🧪', 'Test on the week’s loops'],
  grammarfix: ['✏️', 'Grammar: redo the week’s mistakes'],
  longread: ['📖', 'Longer reading'],
  conversation: ['💬', 'Conversation'],
  corrected: ['⌨', 'One corrected text'],
  exam: ['⏱', 'Practice in exam format'],
  corrections: ['🔍', 'Go through every wrong answer'],
  podcast: ['🎧', 'Podcast, news or film in French'],
  light: ['🌿', 'Light review, then rest'],
  mock: ['⏱', 'Full mock exam'],
  own: ['📌', 'My own task'],
};
export const TYPES = Object.keys(TASKS);

/** How many new loops a day has in that week. */
export function newLoops(n, minutes) {
  return Math.min(planOf(n).loops, Math.floor(minutes / MIN_PER_LOOP));
}

/** The grammar topics one after another: the next one is the first you have not done, whatever the week. */
const GRAMMAR = PLAN.flatMap((w) => w.days);
/** An A1 course covers the grammar of weeks 1 and 2. */
export const grammarTopic = (done, afterCourse) => GRAMMAR[Math.min(GRAMMAR.length - 1, done + (afterCourse ? 10 : 0))];

/**
 * The tasks of a day: [{ id, type, minutes, about, loops? }].
 * course: the name of the next lesson, '' without a course or after its last one.
 * grammar: today's topic (grammarTopic).
 */
export function tasksFor(n, day, { course = '', grammar = GRAMMAR[0] } = {}) {
  const wd = weekday(day);
  const p = planOf(n);
  const pick = course ? 0 : 1;
  let blocks = { ...(n === 0 ? BLOCKS[1] : wd === 5 ? (n === WEEKS ? BLOCKS.mock : BLOCKS.sat) : wd === 6 ? BLOCKS.sun : BLOCKS[phaseOf(n)])[pick] };
  if (n === 0) {
    // The first day: nothing to review yet, the loops have to be made ready.
    delete blocks.review;
    delete blocks.vocab;
    blocks = { prepare: 240 - Object.values(blocks).reduce((a, b) => a + b, 0), ...blocks };
  }
  if (blocks.loops && !p.loops) {
    blocks.review += blocks.loops;
    delete blocks.loops;
  }
  return Object.entries(blocks).map(([type, minutes]) => ({
    id: type, type, minutes, about: type === 'course' ? course : type === 'grammar' ? grammar : aboutOf(type, n, wd, Boolean(course)), ...(type === 'loops' ? { loops: newLoops(n, minutes) } : {}),
  }));
}

const SPEAK = {
  1: ['Yourself: name, home, work, languages', 'Your day, from morning to evening', 'Your family, or a friend', 'What you like to eat, and a meal you cook', 'Your town: what is there, what you do'],
  2: ['A trip you made: where, with whom, what happened', 'Your plans for the next year', 'Ask 10 questions about a flat to rent', 'Compare two cities you know', 'Ask 10 questions about a sports club'],
  3: ['Convince a friend to learn a language with you', 'Working from home: for and against', 'Ask 10 questions about a used car', 'Convince a friend to come to a concert', 'Phones at school: for and against'],
};
const WRITE = {
  1: ['5 sentences about today', 'A message: invite a friend for dinner', '5 sentences about your home', 'A message: you will be late, and why', '5 sentences about your weekend'],
  2: ['An email: ask for information about a course', 'What you did last weekend, 60 words', 'A complaint about an order, 60 words', 'Your opinion of a film, 60 words', 'An invitation with all the details, 60 words'],
  3: ['Finish this story: “Hier soir, dans le métro…”, 80 words', 'Cars in the city centre: one paragraph for, one against', 'Finish this story: “Un chat a pris le bus…”, 80 words', 'Holidays at home or abroad: 3 arguments', 'Rewrite your weakest text of the week'],
};
/** One line on what the task is about on that day. */
export function aboutOf(type, n, wd, course = false) {
  const p = planOf(n, course);
  const f = phaseOf(n);
  const d = Math.min(wd, 4);
  const exam = p.kind === type && d % 2 === 0;
  switch (type) {
    case 'review': return 'Missed loops first, then the loops of the last days';
    case 'vocab': return 'The words that are due, and up to 20 new ones';
    case 'loops': return 'Five short steps for each group of loops';
    case 'reading': return exam ? p.output : ['A Vikidia article, and its quiz', 'A Wikipédia article, and its quiz', 'A news article, and its quiz'][f - 1];
    case 'listening': return exam ? p.output : f === 1 ? 'Loops you know, French only, no text' : 'Slow news, then the text';
    case 'speaking': return exam ? p.output : SPEAK[f][n === 0 ? 0 : d];
    case 'writing': return exam ? p.output : WRITE[f][n === 0 ? 0 : d];
    case 'prepare': return n === 0 ? 'About 100 loops with their subtitles read' : `About ${planOf(n >= WEEKS ? WEEKS : n + 1).loops * 5 || 0} new loops for next week`;
    case 'weektest': return 'Every loop you learnt this week';
    case 'grammarfix': return course ? 'The mistakes in your course homework' : 'The mistakes in your exercises';
    case 'longread': return ['Two or three Vikidia articles', 'One long Wikipédia article', 'Two news articles on one topic'][f - 1];
    case 'conversation': return n === 1 ? 'Find a tutor for one hour a week, from next week' : 'One hour with a tutor or partner';
    case 'corrected': return n === 1 ? '40 to 60 words about yourself' : 'A text of this week, written again without its mistakes';
    case 'exam': return n === 1 ? 'Watch the official tutorials of the four tests' : p.check || p.output;
    case 'corrections': return 'Write each mistake on your list, with the right answer';
    case 'podcast': return f === 1 ? 'A cartoon or a slow podcast; understanding the topic is enough' : 'Slow news, a podcast or a film with French subtitles';
    case 'light': return 'Loops you missed this week';
    case 'mock': return p.check;
    default: return '';
  }
}

// ---------- instructions ----------
// One entry per step: { title, how: [lines], links?, write? (a box for your text), page? (where it opens) }.
const TEF_PREP = ['Official TEF Canada preparation', 'https://www.lefrancaisdesaffaires.fr/en/candidate/test-evaluation-francais/tef-canada/preparation/'];
const TEF_TESTS = ['⏱ TEF tests', '#/tef-tests'];
const RFI = ['RFI: Le français facile', 'https://francaisfacile.rfi.fr/'];
export const HOW = {
  'review.due': { title: 'Missed loops due now', how: ['You hear a loop with the picture hidden. Write the French, then press Enter.', 'These are loops you missed before. Get them right and they come back after 1, 3, 7 and 14 days.', 'Missed the same line twice? Open its explanation, say it aloud 5 times, and write one sentence of your own like it.'] },
  'review.fr': { title: 'Write the French of the last days', how: ['The loops you learnt on the last study days, each asked once.', 'Listen, write the French, press Enter. Replay as often as you need.', '80% is a pass. Do not go back to loops you pass.'] },
  'review.gap': { title: 'Fill the gap, one week later', how: ['Loops you learnt a week ago. Write only the missing words.', '80% is a pass. What you miss comes back by itself.'] },
  'review.old': { title: 'Ten loops from two weeks ago', how: ['Random loops you learnt two weeks ago or earlier. Write the French.', 'This shows what stays in your memory.'] },
  'review.free': { title: 'A test of your choice', how: ['Nothing of the plan is due now.', 'Choose a video you studied before, and “New and missed first”. Stop when the time is up.'], page: '#/test' },
  'vocab.words': { title: 'Your words', how: ['Press “Start the test”: the words that are due today, then new ones, in both directions.', 'Write the article with each noun. Accents are forgiven, but look at the marked ones.', 'Few words yet? Open a 💡 explanation, select a word and press “Add”.'], page: '#/vocabulary' },
  'loops.none': { title: 'No new loops are ready', how: ['A new loop needs its French text. Open 💬 Subtitles and read the text of one or two videos.', 'Then stop this task and start it again: it picks the new loops by itself.'], page: '#/subtitles' },
  'loops.first': { title: 'First listen', how: ['You hear the French of each loop once. Picture and text are hidden, like in the exam.', 'Do not stop, even if you understand little.', 'At the end, say in one sentence what it was about.'] },
  'loops.learn': { title: 'Learn', how: ['Each loop plays twice in full, French and English, with the text.', 'Press 💡 Explain only for lines you cannot work out yourself. The loop waits while you read.'] },
  'loops.shadow': { title: 'Shadow', how: ['You hear the French 5 times, with 3 seconds of silence after each.', 'Repeat aloud in every silence. Copy the rhythm, not only the words.'] },
  'loops.recall': { title: 'Recall: French to English', how: ['You hear the French twice. Say the English aloud.', 'Then press “Show the English” to check, and “Next loop” in the bar below.'] },
  'loops.produce': { title: 'Produce: English to French', how: ['You hear the English twice. Say the French aloud before you look.', 'Press “Play the full loop” to check, then “Next loop” in the bar below.', 'This step is the hardest and helps your speaking most.'] },
  'course.goals': { title: 'What to learn in this lesson', how: ['Read the points before you watch. They tell you what to listen for.', 'Say the French examples aloud once.'] },
  'course.watch': { title: 'Watch the lesson', how: ['Stop after each new point. Write it in Notes beside the video: 10 new words, the rule, 3 example sentences.', 'Repeat every example aloud before you go on.', 'Save the best sentences as loops: Set A, Set B, ＋.'] },
  'course.first': { title: 'Watch the first half', how: ['This lesson is long, so it takes two days. Stop today at the minute shown above, at the next good moment.', 'Stop after each new point. Write it in Notes beside the video: new words, the rule, example sentences.', 'Repeat every example aloud. Then press “Finish task”: the rest comes with the next lesson task.'] },
  'course.rest': { title: 'Watch the second half', how: ['Read your notes of the first half, and say the examples aloud.', 'Go on where you stopped. Write new points in Notes, as before.', 'The homework comes next.'] },
  'course.homework': { title: 'Do the homework', how: ['Stop the video at each exercise and write your answer first.', 'Then play on, check it, and note what was wrong.'] },
  'course.exam': { title: 'Final exam of the unit', how: ['Do it without your notes. Stop the video at each question and write your answer.', 'Under 80%: watch those lessons again before the next unit.'] },
  'course.recall': { title: 'Write it from memory', how: ['Without the video: write the rule in your own words, the new words, and 3 sentences of your own.', 'Then look at your notes and correct them.', 'If you got most of it, finish the lesson. If not, go on with it tomorrow.'], write: true },
  'grammar.study': { title: 'Rule, exercises, corrections', how: ['Read the rule in your grammar book: a quarter of the time.', 'Do the written exercises: half of the time.', 'Check them with the answer key. Write each mistake below, with the right form.'], write: true },
  'reading.read': { title: 'Read, then the quiz', how: ['Press ＋ and search a topic you know something about. In weeks 1 to 5 choose Vikidia.', 'Read it once without looking anything up. What is it about?', 'Read again and tap the words you need. At most 10.', 'Do the quiz under the text.'], page: '#/reading' },
  'listening.loops': { title: 'French only', how: ['Loops you know, one after another. No English, no text, no picture.', 'Lie back or walk around. Try to see the meaning, not the English words.', 'When it ends, it starts again.'] },
  'listening.news': { title: 'Listen first, read later', how: ['Open the newest “Journal en français facile”. Listen once without the text.', 'Note three things you understood. Listen again.', 'Only then read the text, and listen a last time.'], links: [RFI], write: true },
  'listening.video': { title: 'A video in French', how: ['You have not finished any loops in this plan yet. Open a French video you know, without subtitles.', 'Listen for words you know. Understanding the topic is enough.'], page: '#/library' },
  'speaking.talk': { title: 'Speak and record', how: ['Think for 2 minutes. Write only key words, no sentences.', 'Record yourself on your phone. Do not stop when you make a mistake.', 'Listen to it. Note two things to improve, and record it once more.'], write: true },
  'writing.write': { title: 'Write by keyboard', how: ['Write in the box below, without a translator. It is saved with this day.', 'Then read it once more for verbs, once for articles and endings.', 'Copy the text for your tutor if you are not sure of it.'], write: true },
  'prepare.loops': { title: 'Get the next loops ready', how: ['Choose videos where you understand about half. Two or three are enough.', 'Make their loops if they have none: open the video and press ⚡ Auto loops.', 'Then read their subtitles on this page. Loops without text cannot be tested.', 'If time is left, press “Explain all loops” on 💡 Explanations.'], page: '#/subtitles' },
  'weektest.fr': { title: 'Write the French: this week’s loops', how: ['Every loop you learnt this week, in one test.', 'Write the French and press Enter. 80% is a pass.'] },
  'weektest.gap': { title: 'Fill the gap: this week’s loops', how: ['The same loops once more, now only the missing words.'] },
  'grammarfix.redo': { title: 'Redo the week’s mistakes', how: ['Open your exercises of this week. Do every one you got wrong again, without the key.', 'Write one sentence of your own for each rule that is still not clear.'], write: true },
  'longread.read': { title: 'Read longer', how: ['Read for the whole time, with few stops. Look up a word only when you meet it twice.', 'After each text, say in French what it was about: two or three sentences.', 'Then do the quiz.'], page: '#/reading' },
  'conversation.talk': { title: 'Talk with someone', how: ['Ask your tutor to correct you after you finish a sentence, not before.', 'Use the grammar of this week at least five times.', 'Write down five corrections.'], write: true },
  'corrected.write': { title: 'One text, corrected', how: ['Write or rewrite the text below.', 'Give it to your tutor to correct, then write it again without the mistakes.', 'Put the mistakes on your list.'], write: true },
  'exam.practice': { title: 'Like in the exam', how: ['Put your phone away and set the time of the test. Do not stop early.', 'Answer every question. A wrong answer costs nothing.', 'Do not check anything until the end.'], links: [TEF_TESTS, TEF_PREP], write: true },
  'exam.test': { title: 'Timed test', how: ['Do one half of a test: 20 questions. For 40 questions, do the full test.', 'Take one you have not done yet, and keep “Listening 2” and “Reading 2” for the mock exam.', 'Afterwards read why each missed answer is wrong. They wait in “My mistakes”.'], page: '#/tef-tests' },
  'corrections.list': { title: 'Learn from the wrong answers', how: ['For each wrong answer: why is the right one right? Find the word or sentence that shows it.', 'The missed questions of the timed tests are under “My mistakes” on ⏱ TEF tests. Practise them there.', 'Write the mistake and the right answer below.', 'Choose the two most frequent ones for next week.'], links: [TEF_TESTS], write: true },
  'podcast.listen': { title: 'French for pleasure', how: ['Choose something you would like in English too.', 'French sound, French subtitles or none. Do not translate.', 'Write one new expression you want to keep.'], links: [RFI], write: true },
  'light.free': { title: 'A light review', how: ['Do a short test, or listen to loops you like. Stop when you are tired.', 'The rest of the day is free.'], page: '#/test' },
  'mock.exam': { title: 'Full mock exam', how: ['Listening: the full test “Listening 2” on ⏱ TEF tests, audio once.', 'Reading: the full test “Reading 2”, 40 questions in 60 minutes. Then a break of 10 minutes.', 'Writing: A, 80 words in 25 minutes; B, 200 words in 35 minutes.', 'Speaking: A and B in 15 minutes, recorded or with your tutor.'], links: [TEF_TESTS, TEF_PREP], write: true },
  'own.task': { title: 'Your own task', how: ['You added this task yourself.'], write: true },
};
export const STEP_KEYS = Object.keys(HOW);

/** What the player does in a step (public/js/watch.js, study()). */
export const PRESETS = {
  'loops.first': { half: 'first', repeat: 1, gap: 1, then: 'next', hidePicture: true, hideText: true, test: true },
  'loops.learn': { half: 'all', repeat: 2, gap: 1, then: 'next', test: false },
  'loops.shadow': { half: 'first', repeat: 5, gap: 3, then: 'next', test: true },
  'loops.recall': { half: 'first', repeat: 2, gap: 2, then: 'stop', test: true },
  'loops.produce': { half: 'second', repeat: 2, gap: 2, then: 'stop', test: true },
  'listening.loops': { half: 'first', repeat: 1, gap: 1, then: 'next', hidePicture: true, hideText: true, test: true, again: true },
};
const LOOP_STEPS = ['loops.first', 'loops.learn', 'loops.shadow', 'loops.recall', 'loops.produce'];
export const TEST_OF = { 'review.due': 'fr', 'review.fr': 'fr', 'review.gap': 'gap', 'review.old': 'fr', 'weektest.fr': 'fr', 'weektest.gap': 'gap' };

// ---------- the steps of a task ----------

/** The lessons of the course, in playlist order (tef-course.js). */
export function lessonsOf(videos, course) {
  const byId = new Map(videos.map((v) => [v.id, v]));
  return courseLessons((course?.videoIds || []).map((id) => byId.get(id)).filter((v) => v && !v.kind));
}
export const nextLesson = (videos, course, lessons = {}) => lessonsOf(videos, course).find((l) => !lessons[l.id]) || null;
export const lessonTitle = (lesson) => lessonName(lesson.main.title);
/** The lesson as today's task: a long one is done in two days. half: { lessonId: day its first half was done }. */
export function lessonAbout(lesson, half = {}) {
  const stop = stopAt(lesson);
  return lessonTitle(lesson) + (!stop ? '' : half[lesson.id] ? `. Day 2 of 2: from minute ${stop}, and the homework` : `. Day 1 of 2: up to minute ${stop}`);
}

/**
 * The plan week by week, as it comes when each day from `day` on has its lesson:
 * [{ n, monday, loops, lessons: ['1.5', …], grammar: [names], output, check }].
 * d: the state of the plan (start, repeats, days, lessons, half); lessons: of the course.
 */
export function forecast(d, day, lessons = []) {
  // Lessons already done count on their day, the others one a day (long ones two).
  const on = new Map();
  let next = d.days[day]?.some((t) => t.type === 'course' && t.status === 'done') ? addDays(day, 1) : day;
  for (const l of lessons) {
    let when = d.lessons[l.id];
    if (!when) {
      if (stopAt(l) && !d.half?.[l.id]) next = addDays(next, 1);
      when = next;
      next = addDays(next, 1);
    }
    on.set(when, [...(on.get(when) || []), lessonNumber(l)]);
  }
  const courseUntil = lessons.some((l) => !d.lessons[l.id]) ? next : day; // the first day without a lesson
  let topics = Object.entries(d.days).filter(([k, tasks]) => k < day && tasks.some((t) => t.type === 'grammar' && t.status === 'done')).length + (lessons.length ? 10 : 0);
  const one = weekOne(d.start);
  return PLAN.map((_, i) => {
    let monday = addDays(one, 7 * i);
    while (weekOf(d.start, monday, d.repeats) < i + 1) monday = addDays(monday, 7);
    const row = { n: i + 1, monday, loops: 0, lessons: [], grammar: [] };
    let course = false;
    for (let k = 0; k < 7; k += 1) {
      const date = addDays(monday, k);
      const past = date < day && d.days[date];
      const teaches = past ? past.some((t) => t.type === 'course') : date < courseUntil;
      course ||= teaches;
      for (const t of past || tasksFor(i + 1, date, { course: teaches ? 'x' : '' })) {
        row.loops += t.loops || 0;
        if (t.type !== 'grammar') continue;
        const name = past ? t.about : PLAN[Math.min(PLAN.length - 1, Math.floor(topics / 5))].grammar;
        if (!past) topics += 1;
        if (!row.grammar.includes(name)) row.grammar.push(name);
      }
      row.lessons.push(...(on.get(date) || []));
    }
    const { output, check } = planOf(i + 1, course);
    return { ...row, output, check };
  });
}

/** Loops of a video that are new: they have French text, and were neither learnt in this plan nor tested. */
export function newLoopsOf(video, { learnt = {}, tested = new Map() } = {}) {
  if (video.kind || video.source === 'drive') return [];
  return loopsFor({ ...video, testEligible: true }, 'fr').filter((l) => !learnt[`${video.id}/${l.id}`] && !tested.has(`${video.id}/${l.id}`));
}

/** Videos with new loops, best first: the chosen one, one already begun, not practised before the plan, not a lesson. */
export function loopVideos(videos, { videoId = '', learnt = {}, tested, course } = {}) {
  const begun = new Set(Object.keys(learnt).map((k) => k.split('/')[0]));
  const lesson = new Set(course?.videoIds || []);
  const rank = (v) => (v.id === videoId ? 0 : begun.has(v.id) ? 1 : (v.testEligible ? 4 : 2) + (lesson.has(v.id) ? 1 : 0));
  return videos
    .map((video, i) => ({ video, i, loops: newLoopsOf(video, { learnt, tested }) }))
    .filter((x) => x.loops.length)
    .sort((x, y) => rank(x.video) - rank(y.video) || x.i - y.i);
}

const byVideo = (keys) => {
  const map = new Map();
  for (const k of keys) {
    const [v, l] = k.split('/');
    map.set(v, [...(map.get(v) || []), l]);
  }
  return map;
};

/**
 * The steps of a task, worked out when it starts and then kept with it:
 * [{ key, videoId?, loops? (ids), keys? ("video/loop", for tests) }].
 * ctx: { day, week, videos, course, lessons, learnt, videoId, tested, fr, gap } where the last three are
 * histories (test-core.js, historyOf) of all tests, of "Write the French" and of "Fill the gap".
 */
export function stepsFor(task, ctx) {
  // "Reading: 20 questions in 30 minutes" is a timed test, not a text from the Reading page.
  if (['reading', 'listening'].includes(task.type) && /\d+ questions/.test(task.about || '')) return [{ key: 'exam.test' }];
  const { day, videos, learnt = {}, fr = new Map(), gap = new Map(), tested = new Map() } = ctx;
  const alive = new Set(videos.flatMap((v) => (v.loops || []).map((l) => `${v.id}/${l.id}`)));
  const known = Object.entries(learnt).filter(([k]) => alive.has(k));
  // Tests only ask videos marked 🎓: an old miss elsewhere waits until its video is marked.
  const ready = new Set(videos.filter((v) => v.testEligible).flatMap((v) => (v.loops || []).map((l) => `${v.id}/${l.id}`)));
  const tests = known.filter(([k]) => ready.has(k));
  const test = (key, keys) => (keys.length ? [{ key, keys }] : []);
  switch (task.type) {
    case 'review': {
      const dueKeys = [...fr].filter(([k, h]) => ready.has(k) && isDue(h, ctx.now)).map(([k]) => k).slice(0, 40);
      const fresh = tests.filter(([k, d]) => d < day && !fr.has(k)).map(([k]) => k);
      const week = tests.filter(([k, d]) => d <= addDays(day, -7) && !gap.has(k)).map(([k]) => k).slice(0, 30);
      const old = tests.filter(([k, d]) => d <= addDays(day, -14) && !dueKeys.includes(k) && fr.has(k) && Date.parse(fr.get(k).at) < Date.parse(addDays(day, -7)))
        .sort((x, y) => Date.parse(fr.get(x[0]).at) - Date.parse(fr.get(y[0]).at)).map(([k]) => k).slice(0, 10);
      const steps = [...test('review.due', dueKeys), ...test('review.fr', fresh), ...test('review.gap', week), ...test('review.old', old)];
      return steps.length ? steps : [{ key: 'review.free' }];
    }
    case 'weektest': {
      const keys = tests.filter(([, d]) => d >= mondayOf(day) && d <= day).map(([k]) => k);
      return keys.length ? [...test('weektest.fr', keys), ...test('weektest.gap', keys)] : [{ key: 'review.free' }];
    }
    case 'loops': {
      let left = task.loops || 20;
      const steps = [];
      for (const { video, loops } of loopVideos(videos, { ...ctx, tested })) {
        if (!left) break;
        const ids = loops.slice(0, left).map((l) => l.id);
        left -= ids.length;
        steps.push(...LOOP_STEPS.map((key) => ({ key, videoId: video.id, loops: ids })));
      }
      return steps.length ? steps : [{ key: 'loops.none' }];
    }
    case 'course': {
      const lesson = nextLesson(videos, ctx.course, ctx.lessons);
      if (!lesson) return [{ key: 'own.task' }];
      const step = (key, v) => ({ key, videoId: v.id, lesson: lesson.id });
      if (stopAt(lesson) && !ctx.half?.[lesson.id]) return [step('course.goals', lesson.main), step('course.first', lesson.main)];
      if (stopAt(lesson)) return [step('course.rest', lesson.main), ...lesson.homework.map((v) => step('course.homework', v)), step('course.recall', lesson.main)];
      return [step('course.goals', lesson.main), step(lesson.exam ? 'course.exam' : 'course.watch', lesson.main), ...lesson.homework.map((v) => step('course.homework', v)), step('course.recall', lesson.main)];
    }
    case 'listening': {
      if (ctx.week > 5) return [{ key: 'listening.news' }];
      const recent = [...byVideo(known.sort((x, y) => (x[1] < y[1] ? 1 : -1)).map(([k]) => k).slice(0, 60))];
      return recent.length ? recent.map(([videoId, loops]) => ({ key: 'listening.loops', videoId, loops })) : [{ key: 'listening.video' }];
    }
    default: {
      const key = STEP_KEYS.find((k) => k.startsWith(`${task.type}.`));
      return [{ key: key || 'own.task' }];
    }
  }
}

/** Hours of study people need in all to reach a level (the middle of the usual ranges). */
export const LEVELS = [['A2', 285], ['B1', 660], ['B2 (CLB 7)', 1210]];
/** The level that is next, and about when at `perWeek` hours: { level, hours, day }. */
export function nextLevel(hours, day, perWeek = 32) {
  const [level, need] = LEVELS.find(([, n]) => n > hours) || LEVELS.at(-1);
  return { level, hours: need, day: addDays(day, Math.ceil((Math.max(0, need - hours) / perWeek) * 7)) };
}
