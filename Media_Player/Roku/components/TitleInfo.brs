sub init()
    m.stack = m.top.findNode("stack")
    m.part = {}
    for each id in ["logo", "heading", "subheading", "factsLine", "facts", "leftPill", "leftBack", "left", "ratingBox", "ratingBack", "rating", "scoreBox", "scoreBack", "scoreName", "score", "story", "people"]
        m.part[id] = m.top.findNode(id)
    end for
    m.part.logo.observeField("loadStatus", "onLogo")
    m.logoHeight = 72
    m.logoWidth = 380
    m.top.findNode("left").color = orionPale()
end sub

sub showSize()
    if not m.top.large then return
    m.logoHeight = 110
    m.logoWidth = 480
    m.part.heading.font = "font:ExtraLargeBoldSystemFont"
    m.part.story.maxLines = 3
end sub

sub showInfo()
    info = m.top.info
    if info = invalid then return
    for each id in ["heading", "subheading", "facts", "left", "rating", "people"]
        m.part[id].text = info[id]
    end for
    m.part.story.text = info.description
    m.part.score.text = info.score
    widen(m.part.left, m.part.leftBack, 20)
    widen(m.part.rating, m.part.ratingBack, 16)
    widen(m.part.scoreName, m.part.scoreBack, 16)
    m.part.score.translation = [m.part.scoreBack.width + 10, 0]
    if m.part.logo.uri <> info.logo then m.part.logo.uri = info.logo
    arrange()
end sub

sub widen(label as Object, back as Object, extra as Integer)
    back.width = Int(label.boundingRect().width) + extra
end sub

' The logo takes the place of the written name once it is there.
sub onLogo()
    logo = m.part.logo
    if logo.loadStatus = "ready" and logo.bitmapHeight > 0 then
        width = logo.bitmapWidth * m.logoHeight / logo.bitmapHeight
        height = m.logoHeight
        if width > m.logoWidth then
            height = Int(height * m.logoWidth / width)
            width = m.logoWidth
        end if
        logo.width = Int(width)
        logo.height = height
    end if
    arrange()
end sub

sub arrange()
    info = m.top.info
    if info = invalid then return
    facts = []
    if info.facts <> "" then facts.Push(m.part.facts)
    if info.left <> "" then facts.Push(m.part.leftPill)
    if info.rating <> "" then facts.Push(m.part.ratingBox)
    fill(m.part.factsLine, facts)

    lines = []
    if info.logo <> "" and m.part.logo.loadStatus = "ready" then
        lines.Push(m.part.logo)
    else
        lines.Push(m.part.heading)
    end if
    if info.subheading <> "" then lines.Push(m.part.subheading)
    if facts.Count() > 0 then lines.Push(m.part.factsLine)
    if info.score <> "" then lines.Push(m.part.scoreBox)
    if info.description <> "" then lines.Push(m.part.story)
    if info.people <> "" then lines.Push(m.part.people)
    fill(m.stack, lines)
end sub

sub fill(group as Object, nodes as Object)
    group.removeChildrenIndex(group.getChildCount(), 0)
    group.appendChildren(nodes)
end sub
