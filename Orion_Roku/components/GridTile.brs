sub init()
    m.focusBorder = m.top.findNode("focusBorder")
    m.background = m.top.findNode("background")
    m.name = m.top.findNode("name")
    m.poster = m.top.findNode("poster")
    m.poster.observeField("loadStatus", "showName")
end sub

sub showContent()
    item = m.top.itemContent
    if item = invalid then
        m.poster.uri = ""
        m.name.text = ""
        return
    end if
    m.background.color = "0x121621FF"
    if item.orionKind = "network" then
        m.background.color = "0x000000FF"
    else if item.accentColor <> "" and Len(item.accentColor) = 6 then
        m.background.color = "0x" + UCase(item.accentColor) + "FF"
    end if
    m.name.text = item.title
    uri = item.hdPosterUrl
    if uri = invalid then uri = ""
    m.poster.uri = uri
    showName()
end sub

' The title shows until (or unless) a poster covers the tile.
sub showName()
    m.name.visible = m.poster.uri = "" or m.poster.loadStatus <> "ready"
end sub

sub showSelection()
    m.focusBorder.visible = m.top.selected
end sub
