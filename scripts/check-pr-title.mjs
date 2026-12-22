const TYPES = "feat|fix|docs|refactor|test|perf|build|ci|chore|revert";
const PATTERN = new RegExp(`^(${TYPES})\\([a-z0-9]+(?:-[a-z0-9]+)*\\)!?: [a-z0-9].*[^.]$`);
const MAX_LENGTH = 72;

export function checkTitle(title) {
  if (!title) return ["the title is empty"];
  const errors = [];
  if (/#\d+/.test(title)) {
    errors.push(
      "the title names an issue or PR number; put it in the body, since the squash commit appends the PR number itself",
    );
  }
  if (title.length > MAX_LENGTH) {
    errors.push(`the title is ${title.length} characters; the maximum is ${MAX_LENGTH}`);
  }
  if (title.includes("\n") || !PATTERN.test(title)) {
    errors.push(
      `expected type(scope): imperative summary with no final period, such as feat(review): add keyboard grading; type is one of ${TYPES.replaceAll("|", ", ")} and scope is lowercase words joined by hyphens`,
    );
  }
  return errors;
}
