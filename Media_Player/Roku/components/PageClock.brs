sub init()
    m.top.translation = [1040, 34]
    m.top.width = 196
    m.top.horizAlign = "right"
    m.top.font = "font:SmallBoldSystemFont"
    m.top.color = "0xFFFFFFFF"
    m.wholeDay = CreateObject("roDeviceInfo").GetClockFormat() = "24h"
    tick = m.top.findNode("tick")
    tick.observeField("fire", "showTime")
    tick.control = "start"
    showTime()
end sub

sub showTime()
    now = CreateObject("roDateTime")
    now.ToLocalTime()
    hours = now.GetHours()
    minutes = Right("0" + now.GetMinutes().ToStr(), 2)
    if m.wholeDay then
        m.top.text = hours.ToStr() + ":" + minutes
        return
    end if
    half = " AM"
    if hours >= 12 then half = " PM"
    hours = hours mod 12
    if hours = 0 then hours = 12
    m.top.text = hours.ToStr() + ":" + minutes + half
end sub
