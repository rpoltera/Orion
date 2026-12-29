' A song or a music video: its cover is wide enough for a banner, and its second line is the artist.
function isRecording(item as Object) as Boolean
    if item.orionKind = "music" then return true
    return item.orionKind = "video" and (item.section = "musicVideos" or Left(item.section, 18) = "genre:musicVideos:")
end function
