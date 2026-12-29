export function requestAI(path: string, options: RequestInit) {
  if (sessionStorage.getItem("folio-ai-consent") !== "yes") {
    if (
      !confirm(
        "AI sends the selected notes, answers or source text to the configured external model provider. Allow AI requests for this tab session?",
      )
    ) {
      return Promise.resolve(
        Response.json({ error: "AI request cancelled." }, { status: 403 }),
      );
    }
    sessionStorage.setItem("folio-ai-consent", "yes");
  }
  return fetch(path, options);
}
