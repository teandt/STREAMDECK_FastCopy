const tag = process.argv[2] ?? "";
const releaseTag = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;

if (!releaseTag.test(tag)) {
  console.error("Expected a release tag in the format vMAJOR.MINOR.PATCH");
  process.exit(1);
}

console.log(tag.slice(1));
