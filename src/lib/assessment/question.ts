export interface AssessmentQuestion {
  readonly title: string;
  readonly summary: string;
  readonly requirements: readonly string[];
  readonly example: {
    readonly input: string;
    readonly output: string;
  };
  readonly language: string;
  readonly starterCode: string;
}

export const ASSESSMENT_QUESTION: AssessmentQuestion = {
  title: 'Summarise sales by region',
  summary:
    'Write a function that groups sales records by region and returns a total, a count and an average for each region.',
  requirements: [
    'Return an object keyed by region name.',
    'Each value holds the total, the number of sales and the average sale amount.',
    'Round the average to two decimal places.',
    'Do not change the input array.',
    'Return an empty object for an empty input.',
  ],
  example: {
    input: `[
  { region: 'North', amount: 120 },
  { region: 'South', amount: 80 },
  { region: 'North', amount: 60 }
]`,
    output: `{
  North: { total: 180, count: 2, average: 90 },
  South: { total: 80, count: 1, average: 80 }
}`,
  },
  language: 'JavaScript',
  starterCode: `/**
 * Summarise sales by region.
 *
 * @param {Array<{ region: string, amount: number }>} records
 * @returns {Record<string, { total: number, count: number, average: number }>}
 */
function summariseSales(records) {
  const summary = {};

  // Write your solution here.

  return summary;
}
`,
};
