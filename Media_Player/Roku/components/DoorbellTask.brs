' Asks Orion's doorbell service whether something should be on screen, only while
' a video is playing. Network requests have to run in a Task.
sub init()
    m.top.functionName = "watchDoorbell"
end sub

sub watchDoorbell()
    current = invalid
    expires = CreateObject("roTimespan")
    seconds = 0
    picture = 0
    files = []
    while true
        if not m.top.watching then
            current = invalid
            sleep(500)
        else
            started = CreateObject("roTimespan")
            base = doorbellBase(m.top.serverUrl)
            reply = invalid
            if base <> "" then reply = doorbellState(base)
            if reply <> invalid then
                current = invalid
                if type(reply.alert) = "roAssociativeArray" then
                    current = reply.alert
                    seconds = current["left"]
                    expires.Mark()
                end if
            else if current <> invalid then
                ' The service went quiet: never leave a picture up, or a show paused, past its time.
                if expires.TotalSeconds() >= seconds then current = invalid
            end if

            if m.top.watching then
                if current = invalid then
                    m.top.doorbell = { active: false }
                else
                    path = ""
                    if current.picture = true then
                        picture = picture + 1
                        target = "tmp:/doorbell-" + picture.ToStr() + ".jpg"
                        if doorbellPicture(base + "/doorbell/snapshot?id=" + current.id.EncodeUriComponent(), target) then
                            path = target
                            files.Push(target)
                        end if
                        while files.Count() > 3
                            DeleteFile(files.Shift())
                        end while
                    end if
                    m.top.doorbell = { active: true, id: current.id, label: current.label, where: current.name, pause: current.pause = true, picture: path }
                end if
            end if

            ' Every two seconds while quiet, about once a second while a picture is up.
            interval = 2000
            if current <> invalid then interval = 1000
            remaining = interval - started.TotalMilliseconds()
            if remaining < 200 then remaining = 200
            sleep(remaining)
        end if
    end while
end sub

' The doorbell service is on the Orion machine, port 3003, home network only.
function doorbellBase(value as String) as String
    server = value.Trim()
    if server = "" then return ""
    if LCase(Left(server, 8)) = "https://" then return ""
    if LCase(Left(server, 7)) = "http://" then server = Mid(server, 8)
    slash = Instr(1, server, "/")
    if slash > 0 then server = Left(server, slash - 1)
    colon = Instr(1, server, ":")
    if colon > 0 then server = Left(server, colon - 1)
    if server = "" then return ""
    return "http://" + server + ":3003"
end function

function doorbellState(base as String) as Object
    port = CreateObject("roMessagePort")
    request = CreateObject("roUrlTransfer")
    request.SetMessagePort(port)
    ' "app=roku-doorbell" tells Orion this Roku can show the picture.
    request.SetUrl(base + "/doorbell/state?app=roku-doorbell")
    if not request.AsyncGetToString() then return invalid
    message = wait(3000, port)
    if type(message) <> "roUrlEvent" then
        request.AsyncCancel()
        return invalid
    end if
    if message.GetResponseCode() <> 200 then return invalid
    data = ParseJson(message.GetString())
    if type(data) <> "roAssociativeArray" then return invalid
    return data
end function

function doorbellPicture(url as String, target as String) as Boolean
    port = CreateObject("roMessagePort")
    request = CreateObject("roUrlTransfer")
    request.SetMessagePort(port)
    request.SetUrl(url)
    if not request.AsyncGetToFile(target) then return false
    message = wait(3000, port)
    if type(message) <> "roUrlEvent" then
        request.AsyncCancel()
        return false
    end if
    return message.GetResponseCode() = 200
end function
