sub init()
    m.channel = m.top.findNode("channel")
    m.logo = m.top.findNode("logo")
    m.timeline = m.top.findNode("timeline")
end sub

sub showContent()
    item = m.top.itemContent
    if item = invalid then return
    m.channel.text = item.title
    m.logo.uri = item.hdPosterUrl
    m.logo.visible = item.hdPosterUrl <> ""
    clearTimeline()
    programs = ParseJson(item.shortDescriptionLine1)
    if programs = invalid or programs.Count() = 0 then
        addProgramBlock(0, 768, "No programme information", "0x2D3035FF")
        return
    end if
    clock = CreateObject("roDateTime")
    nowSeconds = clock.AsSeconds()
    windowStart = Int(nowSeconds / 1800) * 1800
    windowEnd = windowStart + 7200
    colors = ["0x265B88FF", "0x345F78FF", "0x3A526FFF", "0x4A4E6AFF"]
    colorIndex = 0
    for each program in programs
        startSeconds = Int(program.start / 1000)
        endSeconds = Int(program.end / 1000)
        visibleStart = startSeconds
        if visibleStart < windowStart then visibleStart = windowStart
        visibleEnd = endSeconds
        if visibleEnd > windowEnd then visibleEnd = windowEnd
        if visibleEnd > visibleStart then
            x = Int((visibleStart - windowStart) * 768 / 7200)
            width = Int((visibleEnd - visibleStart) * 768 / 7200)
            if width < 2 then width = 2
            title = program.title
            if title = invalid or title = "" then title = "Programming"
            addProgramBlock(x, width, title, colors[colorIndex Mod colors.Count()])
            colorIndex = colorIndex + 1
        end if
    end for
end sub

sub clearTimeline()
    count = m.timeline.getChildCount()
    if count > 0 then m.timeline.removeChildrenIndex(0, count)
end sub

sub addProgramBlock(x as Integer, width as Integer, title as String, color as String)
    block = CreateObject("roSGNode", "Group")
    block.translation = [x, 3]
    background = CreateObject("roSGNode", "Rectangle")
    background.width = width - 2
    background.height = 48
    background.color = color
    label = CreateObject("roSGNode", "Label")
    label.translation = [8, 6]
    label.width = width - 16
    label.height = 36
    label.text = title
    label.font = "font:SmallBoldSystemFont"
    label.color = "0xF2F4F8FF"
    label.maxLines = 2
    label.wrap = true
    block.appendChild(background)
    block.appendChild(label)
    m.timeline.appendChild(block)
end sub
