' Channels with the retro look start with the snow an old TV shows between two channels.

sub initTuneStatic()
    m.tuneStatic = m.top.findNode("tuneStatic")
    m.tuneStaticTick = m.top.findNode("tuneStaticTick")
    m.tuneStaticTick.observeField("fire", "stirTuneStatic")
end sub

sub showTuneStatic()
    m.tuneStatic.visible = true
    m.tuneStaticTick.control = "start"
end sub

sub hideTuneStatic()
    if not m.tuneStatic.visible then return
    m.tuneStatic.visible = false
    m.tuneStaticTick.control = "stop"
end sub

' One picture, larger than the screen, that keeps jumping about.
sub stirTuneStatic()
    m.tuneStatic.translation = [-Rnd(640), -Rnd(360)]
end sub
