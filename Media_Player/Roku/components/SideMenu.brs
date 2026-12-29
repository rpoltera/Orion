sub init()
    m.closed = m.top.findNode("closed")
    m.opened = m.top.findNode("opened")
    m.mark = m.top.findNode("mark")
    m.rows = m.top.findNode("rows")
    m.icons = m.top.findNode("icons")
    m.here = m.top.findNode("here")
    m.here.color = orionBlue()
    m.mark.blendColor = orionFill()
end sub

sub showEntries()
    m.rows.removeChildrenIndex(m.rows.getChildCount(), 0)
    m.icons.removeChildrenIndex(m.icons.getChildCount(), 0)
    top = 0
    for each entry in m.top.entries
        row = m.rows.createChild("Group")
        row.translation = [0, top]
        addIcon(row, entry.icon, [22, 14], 24)
        addIcon(m.icons, entry.icon, [15, top + 15], 22)
        label = row.createChild("Label")
        label.translation = [66, 0]
        label.height = 52
        label.vertAlign = "center"
        label.font = "font:SmallBoldSystemFont"
        label.text = entry.label
        top = top + 60
    end for
    showCurrent()
end sub

sub addIcon(parent as Object, uri as String, place as Object, size as Integer)
    icon = parent.createChild("Poster")
    icon.translation = place
    icon.width = size
    icon.height = size
    icon.loadDisplayMode = "scaleToFit"
    icon.uri = uri
end sub

sub showCurrent()
    m.here.translation = [0, 158 + m.top.current * 60]
    for index = 0 to m.icons.getChildCount() - 1
        color = "0xC9D3E6FF"
        if index = m.top.current then color = "0xFFFFFFFF"
        m.icons.getChild(index).blendColor = color
    end for
end sub

sub showViewer()
    letter = UCase(Left(m.top.viewer, 1))
    m.top.findNode("letter").text = letter
    m.top.findNode("openLetter").text = letter
    m.top.findNode("viewerName").text = m.top.viewer
end sub

sub showIndex()
    m.closed.visible = m.top.index < 0
    m.opened.visible = m.top.index >= 0
    m.mark.translation = [16, 148 + m.top.index * 60]
    for index = 0 to m.rows.getChildCount() - 1
        color = "0xE9EDF5FF"
        if index = m.top.index then color = "0xFFFFFFFF"
        m.rows.getChild(index).getChild(0).blendColor = color
        m.rows.getChild(index).getChild(1).color = color
    end for
end sub
