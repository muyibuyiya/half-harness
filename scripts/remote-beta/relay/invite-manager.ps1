# Half Harness Remote - Visual Invite Code & Device Manager (Windows WPF)
# Requires OpenSSH client (ssh.exe) with operator SSH config (default host: hh-beta).

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Half Harness · 远程控制邀请码生成器"
        Height="620" Width="560" MinHeight="560" MinWidth="500"
        WindowStartupLocation="CenterScreen"
        Background="#F5F6F8" FontFamily="Microsoft YaHei UI, Segoe UI">
  <Window.Resources>
    <Style TargetType="Button" x:Key="PrimaryBtn">
      <Setter Property="Background" Value="#2F75C3"/>
      <Setter Property="Foreground" Value="White"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="FontSize" Value="13"/>
      <Setter Property="Padding" Value="18,9"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}" CornerRadius="10" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Background" Value="#2563A8"/>
              </Trigger>
              <Trigger Property="IsEnabled" Value="False">
                <Setter TargetName="bd" Property="Opacity" Value="0.55"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style TargetType="Button" x:Key="SecondaryBtn">
      <Setter Property="Background" Value="#FFFFFF"/>
      <Setter Property="Foreground" Value="#1F2937"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="Padding" Value="12,7"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="BorderBrush" Value="#D8DEE8"/>
      <Setter Property="BorderThickness" Value="1"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}" BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="{TemplateBinding BorderThickness}" CornerRadius="9" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Background" Value="#EEF2F7"/>
              </Trigger>
              <Trigger Property="IsEnabled" Value="False">
                <Setter TargetName="bd" Property="Opacity" Value="0.5"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style TargetType="Button" x:Key="DangerBtn" BasedOn="{StaticResource SecondaryBtn}">
      <Setter Property="Foreground" Value="#DC2626"/>
      <Setter Property="BorderBrush" Value="#FECACA"/>
    </Style>
  </Window.Resources>

  <Grid Margin="20">
    <Grid.RowDefinitions>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="Auto"/>
      <RowDefinition Height="*"/>
      <RowDefinition Height="Auto"/>
    </Grid.RowDefinitions>

    <!-- Header -->
    <StackPanel Grid.Row="0" Margin="0,0,0,14">
      <TextBlock Text="Half Harness · 远程控制邀请码生成器" FontSize="19" FontWeight="Bold" Foreground="#0B0C0E"/>
      <TextBlock Text="通过管理员 SSH 连接中继服务签发一次性桌面邀请码（默认 15 分钟有效，请私密发送）" FontSize="12" Foreground="#64748B" Margin="0,4,0,0"/>
    </StackPanel>

    <!-- Controls Card -->
    <Border Grid.Row="1" Background="White" CornerRadius="14" BorderBrush="#E2E8F0" BorderThickness="1" Padding="16" Margin="0,0,0,12">
      <StackPanel>
        <Grid Margin="0,0,0,12">
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="12"/>
            <ColumnDefinition Width="150"/>
          </Grid.ColumnDefinitions>
          <StackPanel Grid.Column="0">
            <TextBlock Text="SSH 主机别名" FontSize="11.5" Foreground="#64748B" Margin="0,0,0,4"/>
            <TextBox x:Name="HostBox" Text="hh-beta" FontSize="13" Padding="9,6" BorderBrush="#CBD5E1" BorderThickness="1"/>
          </StackPanel>
          <StackPanel Grid.Column="2">
            <TextBlock Text="邀请码有效期" FontSize="11.5" Foreground="#64748B" Margin="0,0,0,4"/>
            <ComboBox x:Name="TtlCombo" FontSize="13" Padding="8,6" SelectedIndex="0">
              <ComboBoxItem Content="15 分钟" Tag="15"/>
              <ComboBoxItem Content="30 分钟" Tag="30"/>
              <ComboBoxItem Content="60 分钟（1 小时）" Tag="60"/>
              <ComboBoxItem Content="1440 分钟（24 小时）" Tag="1440"/>
            </ComboBox>
          </StackPanel>
        </Grid>

        <StackPanel Orientation="Horizontal">
          <Button x:Name="IssueBtn" Content="生成邀请码" Style="{StaticResource PrimaryBtn}" Margin="0,0,8,0"/>
          <Button x:Name="CopyBtn" Content="复制当前邀请码" Style="{StaticResource SecondaryBtn}" IsEnabled="False" Margin="0,0,8,0"/>
          <Button x:Name="RefreshDevicesBtn" Content="刷新已绑定设备" Style="{StaticResource SecondaryBtn}"/>
        </StackPanel>
      </StackPanel>
    </Border>

    <!-- Active Invite Result Card -->
    <Border Grid.Row="2" Background="White" CornerRadius="14" BorderBrush="#E2E8F0" BorderThickness="1" Padding="16" Margin="0,0,0,12">
      <StackPanel>
        <DockPanel Margin="0,0,0,8">
          <TextBlock Text="最新生成的邀请码" FontSize="12.5" FontWeight="SemiBold" Foreground="#1E293B"/>
          <TextBlock x:Name="CountdownText" DockPanel.Dock="Right" Text="" FontSize="11.5" FontWeight="SemiBold" Foreground="#2F75C3" HorizontalAlignment="Right"/>
        </DockPanel>
        <TextBox x:Name="CodeBox" IsReadOnly="True" Text="点击上方「生成邀请码」开始签发…"
                 FontFamily="Consolas, Cascadia Mono" FontSize="15" FontWeight="SemiBold"
                 Padding="12,10" Background="#F8FAFC" BorderBrush="#E2E8F0" BorderThickness="1"
                 Foreground="#0F172A" TextWrapping="Wrap"/>
      </StackPanel>
    </Border>

    <!-- Tabs: History & Active Devices -->
    <TabControl Grid.Row="3" Background="White" BorderBrush="#E2E8F0" BorderThickness="1">
      <TabItem Header="本次签发记录">
        <Grid Margin="10">
          <ListBox x:Name="HistoryList" BorderThickness="0" FontFamily="Consolas, Microsoft YaHei UI" FontSize="12"/>
        </Grid>
      </TabItem>
      <TabItem Header="已绑定设备">
        <Grid Margin="10">
          <Grid.RowDefinitions>
            <RowDefinition Height="*"/>
            <RowDefinition Height="Auto"/>
          </Grid.RowDefinitions>
          <ListBox x:Name="DeviceList" Grid.Row="0" BorderBrush="#E2E8F0" BorderThickness="1" FontFamily="Consolas" FontSize="12"/>
          <StackPanel Grid.Row="1" Orientation="Horizontal" HorizontalAlignment="Right" Margin="0,8,0,0">
            <Button x:Name="RevokeBtn" Content="吊销选中设备" Style="{StaticResource DangerBtn}" IsEnabled="False"/>
          </StackPanel>
        </Grid>
      </TabItem>
    </TabControl>

    <!-- Status Bar -->
    <TextBlock x:Name="StatusText" Grid.Row="4" Text="就绪 · 确保本机已配置 SSH 密钥访问中继服务器"
               FontSize="11.5" Foreground="#64748B" Margin="2,10,2,0" TextTrimming="CharacterEllipsis"/>
  </Grid>
</Window>
"@

$reader = New-Object System.Xml.XmlNodeReader $xaml
$window = [Windows.Markup.XamlReader]::Load($reader)

$HostBox = $window.FindName("HostBox")
$TtlCombo = $window.FindName("TtlCombo")
$IssueBtn = $window.FindName("IssueBtn")
$CopyBtn = $window.FindName("CopyBtn")
$RefreshDevicesBtn = $window.FindName("RefreshDevicesBtn")
$CodeBox = $window.FindName("CodeBox")
$CountdownText = $window.FindName("CountdownText")
$HistoryList = $window.FindName("HistoryList")
$DeviceList = $window.FindName("DeviceList")
$RevokeBtn = $window.FindName("RevokeBtn")
$StatusText = $window.FindName("StatusText")

$script:CurrentCode = ""
$script:ExpireAt = $null

function Invoke-RelaySsh([string]$remoteCmd) {
  $hostAlias = $HostBox.Text.Trim()
  if (-not $hostAlias) { throw "SSH 主机别名不能为空" }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = "ssh.exe"
  $psi.Arguments = "-T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=8 $hostAlias `"cd hh-remote-beta/hh-v2-service && sudo docker compose exec -T relay node /app/relay.mjs $remoteCmd`""
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $proc = [System.Diagnostics.Process]::Start($psi)
  $stdout = $proc.StandardOutput.ReadToEnd()
  $stderr = $proc.StandardError.ReadToEnd()
  $proc.WaitForExit()
  if ($proc.ExitCode -ne 0) {
    $msg = ($stderr + " " + $stdout).Trim()
    if (-not $msg) { $msg = "SSH 返回错误码 $($proc.ExitCode)" }
    throw $msg
  }
  return $stdout.Trim()
}

$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromSeconds(1)
$timer.Add_Tick({
  if ($null -eq $script:ExpireAt) {
    $CountdownText.Text = ""
    return
  }
  $rem = $script:ExpireAt - (Get-Date)
  if ($rem.TotalSeconds -le 0) {
    $CountdownText.Text = "已过期"
    $CountdownText.Foreground = [System.Windows.Media.Brushes]::Crimson
    $script:ExpireAt = $null
  } else {
    $CountdownText.Foreground = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.Color]::FromRgb(47, 117, 195))
    $CountdownText.Text = "剩余有效：{0:D2}:{1:D2}" -f [int]$rem.TotalMinutes, $rem.Seconds
  }
})
$timer.Start()

$IssueBtn.Add_Click({
  $ttlItem = $TtlCombo.SelectedItem
  $minutes = if ($ttlItem -and $ttlItem.Tag) { [int]$ttlItem.Tag } else { 15 }
  $IssueBtn.IsEnabled = $false
  $StatusText.Text = "正在连接中继服务器签发邀请码…"
  [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([Action]{}, [System.Windows.Threading.DispatcherPriority]::Background)
  try {
    $code = Invoke-RelaySsh "issue $minutes"
    if (-not $code) { throw "未收到邀请码输出" }
    $script:CurrentCode = $code
    $script:ExpireAt = (Get-Date).AddMinutes($minutes)
    $CodeBox.Text = $code
    $CopyBtn.IsEnabled = $true
    [System.Windows.Clipboard]::SetText($code)
    $stamp = (Get-Date).ToString("HH:mm:ss")
    $HistoryList.Items.Insert(0, "[$stamp · ${minutes}m]  $code")
    $StatusText.Text = "邀请码已签发并自动复制到剪贴板（有效期 $minutes 分钟）"
  } catch {
    $StatusText.Text = "签发失败：$($_.Exception.Message)"
    [System.Windows.MessageBox]::Show("无法签发邀请码：`n$($_.Exception.Message)`n`n请检查本机 SSH 配置（hh-beta）与中继服务状态。", "签发失败", "OK", "Error") | Out-Null
  } finally {
    $IssueBtn.IsEnabled = $true
  }
})

$CopyBtn.Add_Click({
  if ($script:CurrentCode) {
    [System.Windows.Clipboard]::SetText($script:CurrentCode)
    $StatusText.Text = "已复制邀请码到剪贴板"
  }
})

$HistoryList.Add_MouseDoubleClick({
  $sel = $HistoryList.SelectedItem
  if ($sel -and ($sel -match "\]\s+(.+)$")) {
    [System.Windows.Clipboard]::SetText($Matches[1].Trim())
    $StatusText.Text = "已复制历史邀请码到剪贴板"
  }
})

$RefreshDevicesBtn.Add_Click({
  $RefreshDevicesBtn.IsEnabled = $false
  $StatusText.Text = "正在获取已绑定设备列表…"
  [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([Action]{}, [System.Windows.Threading.DispatcherPriority]::Background)
  try {
    $out = Invoke-RelaySsh "list"
    $DeviceList.Items.Clear()
    $lines = $out -split "`r?`n" | Where-Object { $_.Trim() -ne "" }
    foreach ($line in $lines) { [void]$DeviceList.Items.Add($line.Trim()) }
    $StatusText.Text = "已刷新，共 $($DeviceList.Items.Count) 台活跃绑定设备"
  } catch {
    $StatusText.Text = "刷新失败：$($_.Exception.Message)"
  } finally {
    $RefreshDevicesBtn.IsEnabled = $true
  }
})

$DeviceList.Add_SelectionChanged({
  $RevokeBtn.IsEnabled = ($null -ne $DeviceList.SelectedItem)
})

$RevokeBtn.Add_Click({
  $devId = [string]$DeviceList.SelectedItem
  if (-not $devId) { return }
  $confirm = [System.Windows.MessageBox]::Show("确定吊销设备 $devId 的远程访问权限吗？", "确认吊销", "YesNo", "Warning")
  if ($confirm -ne "Yes") { return }
  $RevokeBtn.IsEnabled = $false
  $StatusText.Text = "正在吊销设备 $devId…"
  try {
    $res = Invoke-RelaySsh "revoke $devId"
    $DeviceList.Items.Remove($devId)
    $StatusText.Text = "已吊销设备 $devId ($res)"
  } catch {
    $StatusText.Text = "吊销失败：$($_.Exception.Message)"
    $RevokeBtn.IsEnabled = $true
  }
})

[void]$window.ShowDialog()
