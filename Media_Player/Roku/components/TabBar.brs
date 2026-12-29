sub init()
    m.line = m.top.findNode("line")
    m.line.color = orionBlue()
    m.mark = m.top.findNode("mark")
    m.mark.blendColor = orionFill()
    m.names = m.top.findNode("names")
    m.edges = []
end sub

sub showLabels()
    m.names.removeChildrenIndex(m.names.getChildCount(), 0)
    m.edges = []
    ' The name Orion stands before the first one.
    x = 98
    for each text in m.top.labels
        label = m.names.createChild("Label")
        label.font = "font:SmallestBoldSystemFont"
        label.text = text
        label.height = 40
        label.vertAlign = "center"
        label.translation = [x + 16, 0]
        width = Int(label.boundingRect().width) + 32
        m.edges.Push({ x: x, width: width })
        x = x + width
    end for
end sub

sub showState()
    state = m.top.state
    if state = invalid or m.edges.Count() = 0 then return
    open = m.edges[state.open]
    m.line.translation = [open.x + 16, 36]
    m.line.width = open.width - 32
    m.mark.visible = state.focus >= 0
    m.line.visible = state.focus <> state.open
    if state.focus >= 0 then
        m.mark.translation = [m.edges[state.focus].x, 4]
        m.mark.width = m.edges[state.focus].width
    end if
    for index = 0 to m.names.getChildCount() - 1
        color = "0xEEF2FAFF"
        if index = state.focus or index = state.open then color = "0xFFFFFFFF"
        m.names.getChild(index).color = color
    end for
end sub
