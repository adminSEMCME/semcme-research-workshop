export const EVALUATION_VERSION = 1;
export function evaluationQuestions(speaker) {
  return [
    'Please rate your overall experience during today’s program:',
    'Please evaluate how much you agree or disagree with the following statements: The overall program had sufficient scope and content on the topic:',
    'This program increased my understanding of the subject matter:',
    `The speaker, ${speaker} had sufficient knowledge and was effective in teaching this subject.`,
    'The level of information was appropriate to the audience.',
    'Please rate the quality of the information presented.',
    'Would you recommend this program to a colleague?',
    'If you have any additional comments or suggestions to improve this program, please provide them in the space below:',
    'If you have any additional topics or ideas for future workshops or other SEMCME programs, please provide them in the space below:',
  ];
}
export function validateAnswers(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Object.assign(new Error('Complete all seven required ratings.'), { status: 400 });
  const answers = {};
  for (let i = 1; i <= 7; i++) {
    const value = input[`q${i}`];
    if (!Number.isInteger(value) || value < 1 || value > 5) throw Object.assign(new Error('Complete all seven required ratings using 1 through 5.'), { status: 400 });
    answers[`q${i}`] = value;
  }
  for (const key of ['q8', 'q9']) {
    if (input[key] !== undefined && typeof input[key] !== 'string') throw Object.assign(new Error('Comments must be text.'), { status: 400 });
    const value = (input[key] || '').trim();
    if (value.length > 5000) throw Object.assign(new Error('Please limit each comment to 5,000 characters.'), { status: 400 });
    answers[key] = value;
  }
  return answers;
}
