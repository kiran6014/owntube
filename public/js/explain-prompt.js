// What 💡 Explain asks Google's AI Mode: your tutor prompt and one line. Used by
// the website, the phone app and the server (for the overnight run).

export const PROMPT = `Act as my French tutor for a complete beginner. When I share a French sentence or subtitle, break it down using this exact format:
Full Translation: Natural English meaning.
Word-by-Word Breakdown: Separate each word with its phonetic pronunciation, English meaning, and a crisp, beginner-friendly explanation of its grammar or usage.
How to Use It: 2 short, practical examples showing how I can swap words to make my own sentences.
Keep explanations clear, concise, and easy to digest without overwhelming me with advanced grammar.`;

const linesOf = ({ fr, en }) => [`French: ${fr}`, en ? `English: ${en}` : ''].filter(Boolean).join('\n');

/** A new conversation: the prompt and the first line. */
export const explainUrl = (text) => `https://www.google.com/search?${new URLSearchParams({ udm: '50', q: `${PROMPT}\n\n${linesOf(text)}` })}`;
/** The next line for the same conversation. */
export const nextQuestion = (text) => `Explain this subtitle in the same format:\n${linesOf(text)}`;
