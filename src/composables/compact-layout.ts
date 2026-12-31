// A landscape phone can be wider than the desktop breakpoint.
export const compactLayout = '(max-width: 760px), (pointer: coarse) and (max-height: 499px)'
export const shortLayout = '(max-height: 499px) and ((max-width: 760px) or (pointer: coarse))'
export const sidePanelLayout = `(min-width: 560px) and ${shortLayout}`
