# co-workspace visual usability design

- **Date** 2026-12-27
- **Status** Proposed
- **Related** [Usability acceptance](2026-12-27-co-workspace-usability-acceptance-design.md)

Improve the controls people use to attach a file, recover from a failure, search history, and continue a conversation. Keep the workspace's visual identity and existing token system.

## Findings and changes

| Finding from the synthetic render | Proposed change |
| --- | --- |
| Attachment Remove measured 13.25 × 18 CSS px. Retry measured 70 × 22 CSS px. | Give actionable controls a minimum hit area of 24 × 24 CSS px. Aim for 44 × 44 CSS px for primary touch actions, including Send, Stop, Attach, Remove, and Retry. Allow adjacent chips and labels to wrap. |
| A light-theme input boundary measured 1.55:1 against its adjacent surface. Body text showed strong contrast. | Strengthen the semantic control border token where the boundary identifies the control. Verify a 3:1 contrast ratio against adjacent colors. Keep the body text colors unless the full-app check finds a separate problem. |
| Korean fallback and visual hierarchy need a predictable baseline. | Keep the selected workspace font first. Add explicit Korean fallbacks for Korean UI, using available platform fonts such as Apple SD Gothic Neo and Malgun Gothic, then Noto Sans KR or a generic sans-serif. Keep body and composer text at the reading size. Use a smaller token for supporting metadata and maintain legible line height when Korean wraps. |
| Controls use different border and focus treatments. | Use native buttons for actions and preserve visible labels or accessible names. Apply the shared button and focus tokens to attachment, recovery, search, and file controls. Ensure focus stays visible against each surface and inside scrollable panels. |

Synthetic measurements describe the fixture render. Establish the actual baseline in the running app before applying changes. Keep the patch in the modular workspace and shared tokens it already uses. Retain its original layout and identity.

References — [modular workspace styles](../../services/co-workspace/web/ws/workspace.html), [shared tokens](../../services/co-workspace/web/app/tokens.css).

## Workspace action icons

ChatGPT groups file attachment with other tools and gives dictation and voice separate controls. Claude offers a similar distinction. Co-workspace offers a direct file picker and a single voice conversation control. Standalone dictation with transcript review remains a comparison gap for future work. Scope this visual change to the existing controls in the modular workspace composer, topbar, and account area.

- Use the workspace's shared button, color, sizing, and focus styles. Reuse a shared action icon set if the workspace provides one. The scoped controls currently use text glyphs, so use a small local set of outline pictograms with consistent size, stroke, and `currentColor`. Hide decorative artwork from assistive technology and give each native button a localized name.
- Use a paperclip for **Attach files** and keep the picker one activation away. Use a waveform and the visible localized label **Voice conversation** for the existing control when available. The control starts or stops the spoken exchange. Before activation, provide localized text explaining that voice conversation automatically sends recognized speech. Associate the description with the button for assistive technology.
- Give **Theme** and **Sign out** visible localized text. Use a sun or moon to reinforce the current theme and expose its state with a stable name and `aria-pressed` for a binary toggle, where pressed means dark theme. Keep the existing labeled account settings entry. Keep visible text in each control's accessible name.
- Keep the voice conversation button's name stable and expose whether the mode is active with `aria-pressed`. Keep the localized listening, thinking, and speaking status text visible and available to assistive technology.

## Accessibility and preview verification

Target WCAG 2.1 AA. Use a temporary workspace and synthetic files to render the full app at 375 and 1280 CSS px. Repeat at the app's 140% text setting in both light and dark themes. Verify English and Korean content. Include an uploaded file, a failed upload, a search result, and an active composer so the controls are present during measurement.

- Measure the actionable element's full target, excluding adjacent whitespace. Record width and height before and after, and identify core actions below the 44 px touch goal.
- Check control boundary and focus contrast on their actual adjacent surfaces. Tab through attach, remove, retry, file, search, and composer controls. Verify visible focus and a logical order.
- In both themes, verify that action icons reach 3:1 contrast and that state cues work without color. At 375 CSS px and 140% text size, keep Voice conversation, Theme, and Sign out labels visible when their controls are available, preserve independent touch targets, and check wrapping and horizontal overflow. Verify Attach, Voice conversation, Theme, account settings, and Sign out with keyboard and touch where available. Confirm localized names and state in the accessibility tree for all supported UI locales. Use a test account for sign-out. Verify existing voice availability, the auto-send description before activation, and automatic submission of a final utterance in a test conversation.
- Recover a failed upload with keyboard at desktop width and touch at mobile width. Verify focus lands on a meaningful control after removal.
- Check cropped glyphs, wrapping, horizontal overflow, and panel access at 140%. Record the rendered Korean font and inspect a realistic Korean question and filename.
- Keep screenshots and measured results for both widths and themes with the implementation review.

## Platform impact

The gateway owns the workspace styles. Claude Code and Antigravity runtime contracts and instructions require no changes. The design requires no common-template propagation.
