// "What can I say?" on the live voice panel (components/VoiceControl.tsx).
// Phrasings follow the examples in apps/agents/scorekeeper/src/moth_agent/instructions.py; a test
// checks every tool in VOICE_TOOLS has at least one.
import type { VoiceToolName } from "./protocol";

export type VoiceHelpGroup = { title: string; examples: { say: string; tool: VoiceToolName }[] };

export const VOICE_HELP: VoiceHelpGroup[] = [
  {
    title: "Goals and penalties",
    examples: [
      { say: "Goal Blue twelve, assists seven and twenty-two", tool: "record_goal" },
      { say: "Penalty Yellow nine, tripping", tool: "record_penalty" },
    ],
  },
  {
    title: "Clock and periods",
    examples: [
      { say: "Start the period", tool: "start_period" },
      { say: "Stop the clock", tool: "pause_clock" },
      { say: "Start the clock", tool: "resume_clock" },
      { say: "Set the clock to ten oh two", tool: "set_clock" },
      { say: "End of period", tool: "advance_period" },
    ],
  },
  {
    title: "Lineup",
    examples: [
      { say: "Pull up the lineup", tool: "show_lineup" },
      { say: "Blue twelve is out", tool: "mark_out" },
      { say: "Garvin's back in", tool: "mark_in" },
      { say: "Add sub Jordan Lee for Yellow on defense", tool: "add_sub" },
    ],
  },
  {
    title: "Other",
    examples: [
      { say: "Undo that", tool: "undo_last_event" },
      { say: "What's the score?", tool: "get_game_state" },
    ],
  },
];
