import { Bot, Check, CircleCheckBig, CornerDownRight, FileText, Hash } from 'lucide-react'

// Illustrative handoff on the public access pages. No workspace data is loaded here.
export function WorkspacePreview() {
  return (
    <aside
      aria-hidden
      className="relative hidden min-h-[680px] overflow-hidden rounded-[26px] bg-[#243dbe] text-white lg:flex lg:w-[50%] xl:w-[52%]"
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_68%_78%,#566dff_0%,#344ee1_42%,#233dc3_76%,#2037ae_100%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(#ffffff35_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_top,black,transparent_90%)]" />
      <svg viewBox="0 0 640 820" preserveAspectRatio="xMidYMid slice" fill="none" className="absolute inset-0 size-full text-white/15">
        {[0, 1, 2, 3].map((n) => (
          <path key={n} d={`M-80 ${805 - n * 14} C 130 ${630 - n * 14}, 450 ${1120 - n * 28}, 750 ${410 - n * 20}`} stroke="currentColor" />
        ))}
        <path d="M470-65v105q0 64 64 64h165M502-65v82q0 54 54 54h137" stroke="currentColor" />
        <circle cx="564" cy="104" r="5" fill="#bef878" />
        <circle cx="502" cy="14" r="5" fill="#8da5ff" />
      </svg>
      <div className="relative m-auto flex w-[82%] max-w-[500px] flex-col gap-[clamp(36px,6.6vh,80px)] py-12">
        <div>
          <div className="mb-5 inline-flex items-center gap-2 font-mono text-[11px] font-medium tracking-[.13em] text-[#dde2ff] uppercase">
            <span className="size-2 rounded-full bg-[#c4fa86]" /> Persone + agenti
          </div>
          <p className="text-[clamp(42px,4.25vw,68px)] leading-[1.035] font-semibold tracking-[-.058em] text-balance">
            Dalla chat al
            <br />
            <span className="text-[#d0ff99]">lavoro di squadra.</span>
          </p>
        </div>

        <div className="relative pb-3 text-foreground">
          <div className="relative z-10 w-[88%] -rotate-[2.5deg] rounded-[18px] border border-white/80 bg-white p-5 shadow-[0_20px_38px_-12px_#0a1c8b70]">
            <div className="flex items-center gap-1 border-b pb-3 text-sm font-semibold">
              <Hash size={15} strokeWidth={2} className="text-muted-foreground" />
              lancio-app
            </div>
            <div className="mt-3.5 flex gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#fadaed] text-[13px] font-semibold text-[#944875]">
                GM
              </span>
              <div>
                <p className="text-sm font-semibold">Giulia Mori</p>
                <p className="mt-1 text-[15px] leading-5 text-secondary-foreground">Prepariamo le note di rilascio?</p>
              </div>
            </div>
          </div>
          <div className="relative z-20 mt-5 ml-auto w-[86%] rotate-[2.5deg] rounded-[18px] border border-[#fff] bg-[#fafbff] p-4 shadow-[0_22px_44px_-14px_#06156f88]">
            <div className="flex items-center gap-2">
              <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-[#d5f3e8] text-[#146f58]">
                <Bot size={22} strokeWidth={1.8} />
              </span>
              <span className="text-sm font-semibold">atlas</span>
              <span className="text-xs text-muted-foreground">via @giulia</span>
              <span className="ml-auto flex items-center gap-1 text-xs font-medium text-emerald-700">
                <CircleCheckBig size={14} />
                Fatto
              </span>
            </div>
            <div className="mt-3 flex items-center gap-2.5 rounded-[10px] border bg-white p-3 text-[14px] font-medium">
              <FileText size={17} className="shrink-0 text-primary" /> Note di rilascio.md
              <Check size={16} className="ml-auto text-emerald-600" />
            </div>
            <div className="mt-3.5 flex items-center gap-2 text-[13px]">
              <CornerDownRight className="size-4 shrink-0 text-muted-foreground" />
              <span className="font-medium">Revisione</span>
              <span className="ml-auto grid size-6 shrink-0 place-items-center rounded-[7px] bg-[#e7e1ff] text-[#6749b0]">
                <Bot size={17} />
              </span>
              <span>nova</span>
            </div>
          </div>
          <svg
            className="absolute top-[29%] left-[3%] h-[51%] w-[14%] text-[#d0ff99]"
            viewBox="0 0 50 150"
            fill="none"
            preserveAspectRatio="none"
          >
            <path d="M15 0v92q0 22 22 22h12" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" />
            <circle cx="15" cy="62" r="6" fill="currentColor" />
          </svg>
        </div>
      </div>
    </aside>
  )
}
