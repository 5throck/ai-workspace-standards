/**
 * Fixture pipeline for tests/unit/dispatch-contract.test.ts.
 * Shape: the `default` (or `pipeline`) export is an array of SerialAgentTask.
 */
const pipeline = [
  {
    description: "Fixture phase",
    role: "automation-engineer",
    task: "Fixture task used to prove a valid --pipeline file passes validation",
  },
];

export default pipeline;
