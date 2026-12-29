' Quality, sound and subtitles of one title. The title's page and the video being
' watched both carry a set: what the viewer asked for ("" leaves it to Orion) and
' what Orion offers and picked. The Settings panel works on either.

function noChoices() as Object
    return { ask: "best", askAudio: "", askSubtitle: "", qualities: [], audioTracks: [], audioTrack: -1, subtitles: [], subtitle: -1, picture: "" }
end function

sub learnChoices(choices as Object, data as Object)
    for each list in ["qualities", "audioTracks", "subtitles"]
        choices[list] = []
        if type(data[list]) = "roArray" then choices[list] = data[list]
    end for
    choices.audioTrack = -1
    if data.audioTrack <> invalid then choices.audioTrack = data.audioTrack
    choices.subtitle = -1
    if data.subtitle <> invalid then choices.subtitle = data.subtitle
    choices.picture = stringValue(data, "video")
end sub

function qualityName(choices as Object) as String
    for each quality in choices.qualities
        if quality.id = choices.ask then return stringValue(quality, "label")
    end for
    if choices.ask = "best" then return "Automatic"
    return choices.ask
end function

function trackName(tracks as Object, chosen as Integer, none as String) as String
    for each track in tracks
        if track.index = chosen then return stringValue(track, "label")
    end for
    return none
end function

function badgesOf(choices as Object) as Object
    badges = []
    for each text in [choices.picture, trackName(choices.audioTracks, choices.audioTrack, ""), trackName(choices.subtitles, choices.subtitle, "")]
        if text <> "" then badges.Push(text)
    end for
    return badges
end function
