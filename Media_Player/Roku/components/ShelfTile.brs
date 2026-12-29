sub init()
    m.name = m.top.findNode("name")
    m.poster = m.top.findNode("poster")
    m.labelGroup = m.top.findNode("labelGroup")
    m.cardLabel = m.top.findNode("cardLabel")
    m.progressBack = m.top.findNode("progressBack")
    m.progressBar = m.top.findNode("progressBar")
    m.corners = m.top.findNode("corners")
    m.glow = m.top.findNode("glow")
    m.glow.blendColor = orionBlue()
    m.progressBar.color = orionBlue()
    m.poster.observeField("loadStatus", "showName")
end sub

sub showContent()
    item = m.top.itemContent
    if item = invalid then
        m.poster.uri = ""
        return
    end if
    m.name.text = item.title
    m.poster.uri = item.hdPosterUrl
    m.cardLabel.text = item.cardLabel
    m.labelGroup.visible = item.cardLabel <> ""
    begun = item.orionProgress > 0 and item.orionProgress < 95
    m.progressBack.visible = begun
    m.progressBar.visible = begun
    m.progressBar.width = Int(136 * item.orionProgress / 100)
    showName()
end sub

' The title shows until (or unless) a poster covers the tile.
sub showName()
    m.name.visible = m.poster.uri = "" or m.poster.loadStatus <> "ready"
end sub

sub showSelection()
    m.glow.visible = m.top.selected
end sub

sub showPageColor()
    m.corners.blendColor = m.top.pageColor
end sub
