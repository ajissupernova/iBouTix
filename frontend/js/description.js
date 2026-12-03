(function (root) {
  function inline(text) {
    text = escapeHTML(text);
    return text.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\+\+(.+?)\+\+/g, "<u>$1</u>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  }

  function formatDescription(source) {
    const lines = String(source || "").split(/\r?\n/);
    const blocks = [];
    let paragraph = [];
    const flush = () => {
      if (paragraph.length) blocks.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
      paragraph = [];
    };

    for (const line of lines) {
      const heading = line.match(/^(#{1,2})\s+(.+)$/);
      if (heading) {
        flush();
        blocks.push(`<${heading[1].length === 1 ? "h2" : "h3"}>${inline(heading[2])}</${heading[1].length === 1 ? "h2" : "h3"}>`);
      } else if (line.trim()) {
        paragraph.push(line);
      } else {
        flush();
      }
    }
    flush();
    return blocks.join("");
  }

  function escapeHTML(value) {
    return value.replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  root.formatDescription = formatDescription;
  if (typeof module !== "undefined") module.exports = formatDescription;
})(globalThis);
