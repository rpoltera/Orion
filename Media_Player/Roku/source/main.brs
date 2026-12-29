sub Main(args as Dynamic)
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.SetMessagePort(port)

    scene = screen.CreateScene("MainScene")
    registry = CreateObject("roRegistrySection", "Orion")
    ' Preserve the user's saved connection across upgrades and restarts.
    serverUrl = registry.Read("serverUrl")

    input = CreateObject("roInput")
    input.SetMessagePort(port)
    input.EnableTransportEvents()
    device = CreateObject("roDeviceInfo")
    device.SetMessagePort(port)
    device.EnableLowGeneralMemoryEvent(true)
    monitor = CreateObject("roAppMemoryMonitor")
    if monitor <> invalid then
        monitor.SetMessagePort(port)
        monitor.EnableMemoryWarningEvent(true)
        if FindMemberFunction(monitor, "GetChannelMemoryLimit") <> invalid then
            limits = monitor.GetChannelMemoryLimit()
            print "[Orion Memory] Limits: "; FormatJson(limits)
        end if
    end if
    memoryClock = CreateObject("roTimespan")
    memoryClock.Mark()
    screen.Show()
    scene.serverUrl = serverUrl
    scene.startupReady = true
    if type(args) = "roAssociativeArray" then scene.launchRequest = args
    while true
        message = wait(10000, port)
        if type(message) = "roSGScreenEvent" then
            if message.isScreenClosed() then return
        else if type(message) = "roInputEvent" then
            if message.IsInput() then handleInput(input, scene, message.GetInfo())
        else if type(message) = "roAppMemoryMonitorEvent" then
            scene.memoryPressure = true
        else if type(message) = "roDeviceInfoEvent" then
            updateMemoryPressure(monitor, device, scene)
        end if
        if memoryClock.TotalMilliseconds() >= 10000 then
            updateMemoryPressure(monitor, device, scene)
            memoryClock.Mark()
        end if
    end while
end sub

' Something said into the remote about what is playing, or a title to open.
' Roku waits five seconds for the answer to a spoken command.
sub handleInput(input as Object, scene as Object, request as Object)
    if request.type = "transport" then
        input.EventResponse({ id: request.id, status: scene.callFunc("spokenCommand", request) })
    else
        scene.launchRequest = request
    end if
end sub

sub updateMemoryPressure(monitor as Dynamic, device as Object, scene as Object)
    level = device.GetGeneralMemoryLevel()
    pressure = level = "low" or level = "critical"
    if monitor <> invalid then
        percent = monitor.GetMemoryLimitPercent()
        available = monitor.GetChannelAvailableMemory()
        if percent >= 80 then pressure = true
        if pressure then print "[Orion Memory] Used percent="; percent; " available KB="; available
    end if
    scene.memoryPressure = pressure
end sub
