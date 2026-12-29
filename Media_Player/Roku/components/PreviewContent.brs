' What a small preview player is given: a saved trailer, or scenes from the movie itself (a playlist).
function previewContent(url as String, title = "" as String) as Object
    content = CreateObject("roSGNode", "ContentNode")
    content.title = title
    content.url = url
    content.streamFormat = "mp4"
    if Instr(1, url, ".m3u8") > 0 then content.streamFormat = "hls"
    return content
end function
