export default function ActionGuidePage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h2 className="mb-2 text-2xl font-bold">Action guide</h2>
      <p className="mb-5 text-sm text-slate-400">
        A quick reference for recording contacts and match events during a set.
      </p>

      <div className="space-y-4">
        <section className="rounded-lg border border-slate-700 bg-slate-800 p-4">
          <h3 className="mb-2 font-semibold text-slate-100">Recording a contact</h3>
          <p className="text-sm leading-6 text-slate-300">
            Select the team and player, choose a contact action, then choose its result. Poor
            results may ask for a more specific error before they are saved. A completed point
            updates the score automatically.
          </p>
        </section>

        <section className="rounded-lg border border-slate-700 bg-slate-800 p-4">
          <h3 className="mb-2 font-semibold text-slate-100">Attack and block</h3>
          <ul className="space-y-3 text-sm leading-6 text-slate-300">
            <li>
              <span className="font-semibold text-sky-200">Block touch:</span> choose Attack →
              Neutral. Then choose whether the ball was retrieved by the attacking team or went
              onto the opposite court; the team selector follows that choice.
            </li>
            <li>
              <span className="font-semibold text-sky-200">Kill block:</span> choose Attack →
              Poor → Blocked, then select the opposing front-row blocker. The attack and winning
              block are recorded together.
            </li>
            <li>
              Block is not a separate contact action. Other poor attack results include out,
              into the net, net violation, and player violation.
            </li>
          </ul>
        </section>

        <section className="rounded-lg border border-slate-700 bg-slate-800 p-4">
          <h3 className="mb-2 font-semibold text-slate-100">Other actions</h3>
          <ul className="space-y-2 text-sm leading-6 text-slate-300">
            <li>
              <span className="font-semibold text-sky-200">Serve:</span> record the serving
              player and result, including an ace or missed serve.
            </li>
            <li>
              <span className="font-semibold text-sky-200">
                Reception, set, dig, and freeball:
              </span>{' '}
              choose the player and rate the contact; the result guides the next team action.
            </li>
            <li>
              <span className="font-semibold text-sky-200">Timeout:</span> use the Timeout button
              in the set, choose the team, and the timeout is saved in set history with the
              current score.
            </li>
          </ul>
        </section>
      </div>
    </div>
  )
}
