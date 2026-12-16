/* About PMI: what the platform does and who made it. The descriptions are the ones the team supplied; nothing is added to them. */
(function (global) {
  "use strict";
  var R = global.PMIRender, esc = R.esc;
  var TEAM = [
    { name: "Nandini Rathod", role: "Application Development & Integration", title: "Architect", fields: ["Full-Stack Integration", "BIM Workflows", "Environmental Intelligence"],
      text: "Responsible for bringing the different computational engines, research components and interfaces into one functioning application, including the final integrated prototype." },
    { name: "Chloe Hraibeh", role: "System Architecture · Decision Intelligence · Harness Engineering", title: "Architect and Event Operations Specialist", extra: "Formal Architect & Entrepreneur", fields: ["System Architecture", "Decision Intelligence", "Harness Engineering"],
      text: "Responsible for defining how PMI works as an overall computational system, coordinating development agents, establishing technical requirements and connecting the different research components." },
    { name: "Ahmed Belahcen", role: "Computational Engineering & Predictive Intelligence", title: "Formal Architect & Entrepreneur", fields: ["Machine Learning", "Construction Scheduling", "Numerical Methods"],
      text: "Responsible for developing and qualifying the mathematical, predictive and construction computation components that support PMI's analytical capabilities." }
  ];
  var DOES = [["model", "Model Intelligence", "Imports IFC models and compares a revision with its baseline."], ["construction", "Construction Intelligence", "Turns quantities into activities, a programme and a Gantt."], ["predictive", "Predictive Intelligence", "Shows what a revision does to time and cost, and holds the research results."],
    ["decision", "Decision Intelligence", "Compares recovery strategies and recommends one."], ["pm", "Project Management", "Keeps objectives, decisions and exports."], ["raci", "Responsibilities (RACI)", "Assigns people to open information."]];
  function person(p) {
    return '<article class="tm-card"><div class="tm-initials" role="img" aria-label="' + esc(p.name) + '">' + esc(p.name.split(" ").map(function (w) { return w.charAt(0); }).join("")) + '</div><div><h3>' + esc(p.name) + '</h3><p class="tm-title">' + esc(p.title) + (p.extra ? "<br>" + esc(p.extra) : "") + "</p>" +
      (p.role === p.fields.join(" · ") ? "" : '<p class="tm-role">' + esc(p.role) + "</p>") + '<ul class="tm-fields">' + p.fields.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul><p>" + esc(p.text) + "</p></div></article>";
  }
  R.about = function () {
    return '<article class="tm"><header class="page-head"><img class="tm-logo" src="assets/pmi-logo.svg" alt="PMI" width="1092" height="371"><h1>About PMI</h1><p class="tm-lead">PMI brings together architectural thinking, computational engineering and intelligent construction workflows to create an integrated approach to building analysis and decision-making.</p></header>' +
      '<section aria-labelledby="tm-team"><h2 id="tm-team">Our team</h2><div class="tm-grid">' + TEAM.map(person).join("") + "</div></section>" +
      '<section class="panel" aria-labelledby="tm-does"><h2 id="tm-does">What PMI does</h2><ul class="tm-does">' + DOES.map(function (d) { return '<li><a href="#' + d[0] + '">' + esc(d[1]) + "</a><span>" + esc(d[2]) + "</span></li>"; }).join("") + "</ul></section>" +
      '<section class="panel" aria-labelledby="tm-limits"><h2 id="tm-limits">Limits of the prototype</h2><ul><li>The programme covers structural works: footings, columns, walls, beams, slabs and stairs. Other trades need their own quantities and rates.</li><li>Rates and crew sizes are declared project assumptions. They are hypothetical, not BEDEC prices. No programme, cost or strategy has been approved.</li>' +
      "<li>The trained research models are shown with their recorded results. They are not used for the open project.</li><li>PMI runs on one computer without sign-in. Names are typed, not verified, and “View as” does not control access.</li></ul></section></article>";
  };
})(window);
