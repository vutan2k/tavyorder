import CoreGraphics
import Foundation

// Gõ text Unicode thật ở tầng OS (CGEvent) — dùng cho tiếng Việt có dấu.
// Dùng: uitype "text"        -> gõ text
//       uitype --clear "txt" -> cmd+A, delete rồi gõ text
//       uitype --clear       -> chỉ cmd+A, delete

func keyCombo(_ key: CGKeyCode, flags: CGEventFlags) {
    let src = CGEventSource(stateID: .hidSystemState)
    let down = CGEvent(keyboardEventSource: src, virtualKey: key, keyDown: true)
    down?.flags = flags
    down?.post(tap: .cghidEventTap)
    let up = CGEvent(keyboardEventSource: src, virtualKey: key, keyDown: false)
    up?.flags = flags
    up?.post(tap: .cghidEventTap)
    usleep(30_000)
}

func typeText(_ s: String) {
    let src = CGEventSource(stateID: .hidSystemState)
    for ch in s {
        let units = Array(String(ch).utf16)
        if let down = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: true) {
            units.withUnsafeBufferPointer { buf in
                down.keyboardSetUnicodeString(stringLength: buf.count, unicodeString: buf.baseAddress!)
            }
            down.post(tap: .cghidEventTap)
        }
        if let up = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: false) {
            up.post(tap: .cghidEventTap)
        }
        usleep(18_000)
    }
}

let args = Array(CommandLine.arguments.dropFirst())
var clear = false
var text = ""
for a in args {
    if a == "--clear" { clear = true } else { text += (text.isEmpty ? "" : " ") + a }
}
if clear {
    keyCombo(0, flags: .maskCommand) // A
    keyCombo(51, flags: [])          // delete
    usleep(80_000)
}
if !text.isEmpty { typeText(text) }
