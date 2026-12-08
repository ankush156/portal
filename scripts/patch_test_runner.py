import re

with open(r'c:\Users\Ankush\Desktop\Portal\frontend\test\test.js', 'r', encoding='utf-8') as f:
    code = f.read()

# 1. State variables
code = code.replace(
    'let currentIdx        = 0;',
    'let currentIdx        = 0;\nlet currentLang       = "en";\nlet activeSectionName = null;\nlet sectionMap        = {};'
)

# 2. Section functions and updated renderPalette
section_logic = """
// ============================================================
// Section Bar & Language Selector (Image 1 style)
// ============================================================

function setupSections() {
  const bar = document.getElementById("test-section-bar");
  const tabsContainer = document.getElementById("section-tabs");
  const langSelect = document.getElementById("lang-select");

  sectionMap = {};
  questions.forEach((q, idx) => {
    const sec = q.sectionName || "Default Section";
    if (!sectionMap[sec]) sectionMap[sec] = [];
    sectionMap[sec].push(idx);
  });

  const sectionNames = Object.keys(sectionMap);
  if (sectionNames.length > 1) {
    bar.style.display = "flex";
    tabsContainer.innerHTML = "";

    sectionNames.forEach((secName, i) => {
      const btn = document.createElement("button");
      btn.className = "section-tab-btn" + (i === 0 ? " active" : "");
      btn.textContent = secName;
      btn.onclick = () => switchSection(secName);
      tabsContainer.appendChild(btn);
    });

    activeSectionName = sectionNames[0];
  } else {
    bar.style.display = "none";
    activeSectionName = null;
  }

  if (langSelect) {
    langSelect.value = currentLang;
    langSelect.onchange = (e) => {
      currentLang = e.target.value;
      loadQuestion();
    };
  }
}

function switchSection(secName) {
  activeSectionName = secName;
  const buttons = document.querySelectorAll(".section-tab-btn");
  buttons.forEach(btn => {
    btn.classList.toggle("active", btn.textContent === secName);
  });

  // Jump to first question of this section
  if (sectionMap[secName] && sectionMap[secName].length > 0) {
    jumpToQuestion(sectionMap[secName][0]);
  } else {
    renderPalette();
  }
}
"""

code = code + "\n" + section_logic

# 3. Add setupSections call into initNormalMode
code = code.replace(
    'initStateArrays();\n  startedAt = new Date().toISOString();',
    'initStateArrays();\n  setupSections();\n  startedAt = new Date().toISOString();'
)
code = code.replace(
    'initStateArrays();\r\n  startedAt = new Date().toISOString();',
    'initStateArrays();\r\n  setupSections();\r\n  startedAt = new Date().toISOString();'
)

# 4. Modify renderPalette to filter by activeSectionName
old_palette_for = "  questions.forEach((q, i) => {"
new_palette_for = """  const indices = activeSectionName && sectionMap[activeSectionName] 
    ? sectionMap[activeSectionName] 
    : questions.map((_, idx) => idx);

  indices.forEach((i, pos) => {
    const q = questions[i];"""

code = code.replace(old_palette_for, new_palette_for)

# Also update textContent on node: show 1-indexed number for this section (e.g. 1 to 25)
code = code.replace(
    'node.textContent = i + 1;',
    'node.textContent = (activeSectionName && sectionMap[activeSectionName]) ? (pos + 1) : (i + 1);'
)

# 5. Language support in renderQuestionContent and renderOptions
code = code.replace(
    'const c = q.contentJson;',
    'const c = (currentLang === "hi" && q.contentJsonHi) ? q.contentJsonHi : q.contentJson;'
)

old_opts_block = """  // Build a unified list: [{id, text}]
  let opts = [];
  if (Array.isArray(q.optionsJson) && q.optionsJson.length) {
    opts = q.optionsJson.map(o => ({ id: o.id, text: o.text }));"""

new_opts_block = """  // Build a unified list: [{id, text}]
  let opts = [];
  const rawOpts = (currentLang === "hi" && Array.isArray(q.optionsJsonHi) && q.optionsJsonHi.length)
    ? q.optionsJsonHi
    : q.optionsJson;
  if (Array.isArray(rawOpts) && rawOpts.length) {
    opts = rawOpts.map(o => ({ id: o.id, text: o.text }));"""

code = code.replace(old_opts_block, new_opts_block)

# 6. When jumping to question, update active tab highlight if changed
old_jump = "function jumpToQuestion(idx) {"
new_jump = """function jumpToQuestion(idx) {
  const targetSec = questions[idx] && questions[idx].sectionName;
  if (targetSec && targetSec !== activeSectionName) {
    activeSectionName = targetSec;
    const buttons = document.querySelectorAll(".section-tab-btn");
    buttons.forEach(btn => {
      btn.classList.toggle("active", btn.textContent === targetSec);
    });
  }"""
code = code.replace(old_jump, new_jump)

with open(r'c:\Users\Ankush\Desktop\Portal\frontend\test\test.js', 'w', encoding='utf-8') as f:
    f.write(code)

print("SUCCESSFULLY APPLIED ALL SECTION & LANGUAGE CHANGES TO TEST.JS")
