const REVIEW_TYPE = "self-evolution-review";
const REVIEW_PROMPT = `收尾复核：核对产物与证据，收回无证据的完成表述；有已授权未完成的事先做完，被阻塞就说明阻塞点。有新经验才往 /home/duanz/.pi/agent/memory/evolution-ledger.md 追加一行「触发条件 → 动作 → 验证方式 | 试用 | 日期」，没有不写；不写密钥。只动台账，不改 AGENTS.md、技能、配置、服务。只输出一行：有新经验或未完成项写「复核：<一句话>」，没有就写「复核：无」。`;

export default function selfEvolutionCheck(pi) {
  let run = { active: false, toolCount: 0, reviewRequested: false };

  pi.on("before_agent_start", () => {
    run = { active: true, toolCount: 0, reviewRequested: false };
  });

  pi.on("tool_execution_start", () => {
    if (run.active) run.toolCount += 1;
  });

  pi.on("agent_before_settle", (event) => {
    if (!run.active || run.toolCount < 3 || run.reviewRequested || event.outcome !== "completed") {
      return;
    }

    run.reviewRequested = true;
    return {
      entries: [
        ...event.entries,
        {
          type: "custom_message",
          customType: REVIEW_TYPE,
          content: REVIEW_PROMPT,
          display: false,
        },
      ],
      continue: true,
    };
  });

  pi.on("agent_settled", () => {
    run.active = false;
  });
}
