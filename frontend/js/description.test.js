const assert = require("node:assert/strict");
const test = require("node:test");
const formatDescription = require("./description.js");

test("formats headings and emphasis while escaping HTML", () => {
  assert.equal(
    formatDescription("# Event\n\n**Bold**, *italic*, ++underlined++\n<script>alert(1)</script>"),
    "<h2>Event</h2><p><strong>Bold</strong>, <em>italic</em>, <u>underlined</u><br>&lt;script&gt;alert(1)&lt;/script&gt;</p>"
  );
});
