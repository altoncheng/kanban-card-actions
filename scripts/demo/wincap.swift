// wincap list: on-screen windows of Obsidian, with ids and sizes.
// wincap <windowID> <outdir> <seconds> <fps>: PNG frames of one window only (no overlays, no cursor).
import AppKit
let a = CommandLine.arguments
if a.count > 1 && a[1] == "list" {
  let info = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
  for w in info where (w[kCGWindowOwnerName as String] as? String) == "Obsidian" {
    let b = w[kCGWindowBounds as String] as! [String: Any]
    print(w[kCGWindowNumber as String]!, b["Width"]!, "x", b["Height"]!)
  }
  exit(0)
}
let wid = CGWindowID(UInt32(a[1])!)
let out = a[2], secs = Double(a[3])!, fps = Double(a[4])!
let start = Date()
var i = 0
var frames: [CGImage] = []
while Date().timeIntervalSince(start) < secs {
  let t = Date()
  if let img = CGWindowListCreateImage(.null, .optionIncludingWindow, wid, [.boundsIgnoreFraming, .bestResolution]) { frames.append(img) }
  let left = 1.0 / fps - Date().timeIntervalSince(t)
  if left > 0 { usleep(useconds_t(left * 1e6)) }
}
let took = Date().timeIntervalSince(start)
for img in frames {
  i += 1
  let rep = NSBitmapImageRep(cgImage: img)
  try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: String(format: "%@/frame_%05d.png", out, i)))
}
print(i, "frames in", took, "s")
