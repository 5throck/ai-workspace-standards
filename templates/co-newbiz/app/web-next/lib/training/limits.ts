// Shared training learner-capacity limits (design 2026-12-19-training-demo-scenarios-design
// revision 2026-12-21 and migration 0232_training_learners_cap20.sql).
// Practice scenarios accept 1..20 learners; showcase scenarios remain fixed to 1.
export const TRAINING_MIN_LEARNERS = 1;
export const TRAINING_MAX_LEARNERS = 20;
