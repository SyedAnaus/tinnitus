import { banner, h } from "../ui.js";

const WEEKS = [
  ["Understanding tinnitus", "What tinnitus is, why the brain notices it, and why it often gets less bothersome over time."],
  ["Relaxation", "Breathing and muscle relaxation to lower the stress that makes tinnitus feel louder."],
  ["Sound enrichment", "Using gentle background sound so silence doesn't spotlight the tinnitus."],
  ["Thoughts about tinnitus", "Spotting and testing worrying thoughts like \"it will never get better\"."],
  ["Sleep", "Routines and sound for falling and staying asleep despite tinnitus."],
  ["Focus and attention", "Training attention to shift away from the tinnitus during daily tasks."],
  ["Hearing tactics", "Getting more from conversations, and when hearing aids may help."],
  ["Keeping it going", "A personal plan for setbacks and for keeping the gains."],
];

export function render(root) {
  root.append(
    h("h1", {}, "Retrain"),
    h("p", { class: "lead" }, "Cognitive behavioural therapy (CBT) has the strongest evidence for making tinnitus less bothersome. This page shows how an app could deliver it."),
    h("div", { class: "stack" },
      banner("prototype", "Design prototype", "These screens show the planned design. The real lessons would be written and tested with clinicians."),
      h("section", { class: "card" },
        h("h2", {}, "The evidence"),
        h("ul", { class: "stack", style: { paddingLeft: "20px" } },
          h("li", {}, "A Cochrane review (2020) found CBT probably reduces the impact of tinnitus on quality of life."),
          h("li", {}, "In the UNITI trial (2025, 461 patients), app-delivered CBT helped about as much as hearing aids, and much more than sound therapy alone, without any clinician guidance."),
          h("li", {}, "A small trial of a CBT chatbot (MindEar, 2024, about 30 people) found distress dropped, which is promising but needs larger studies."))),
      h("section", { class: "card stack" },
        h("h2", {}, "8-week programme"),
        h("div", { class: "grid-2" }, WEEKS.map(([title, text], i) =>
          h("div", { class: "card quiet" }, h("strong", {}, `Week ${i + 1}: ${title}`), h("p", { class: "muted small", style: { margin: "6px 0 0" } }, text))))),
      h("section", { class: "card stack" },
        h("h2", {}, "Example lesson: why tinnitus feels louder on bad days"),
        h("p", {}, "Tinnitus is very common: roughly 1 in 10 adults has it. For most people it's mainly the brain's attention and alarm systems that decide how much it bothers them, not how loud it is."),
        h("p", {}, "When you're stressed or tired, the brain treats the sound as more important and keeps returning to it. When you're calm or busy, it fades into the background. That's why the same tinnitus can feel very different from day to day, and why relaxation and attention training can help even though the sound itself doesn't change."),
        h("p", { class: "muted small" }, "Try this: notice one moment today when you forgot about your tinnitus. What were you doing?")),
      h("section", { class: "card stack" },
        h("h2", {}, "AI coach concept"),
        h("div", { class: "chat" },
          h("div", { class: "bubble me" }, "My tinnitus was terrible last night and I couldn't sleep."),
          h("div", { class: "bubble" }, "That sounds exhausting. Nights are often the hardest because there's less sound around. Would you like to set up a soft background sound for bedtime, or try the 5-minute wind-down exercise from week 5?")),
        h("h3", {}, "Safety rules the coach would follow"),
        h("ul", { class: "small", style: { paddingLeft: "20px" } },
          h("li", {}, "Only guides users through clinician-approved CBT lessons and exercises. It never diagnoses or gives medical advice."),
          h("li", {}, "Watches for signs of crisis and immediately shows help (in the US, call or text 988), and offers a human contact."),
          h("li", {}, "Says clearly that it's an AI, and keeps conversations private on the device.")))));
}
