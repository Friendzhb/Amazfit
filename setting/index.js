AppSettingsPage({
  build(props) {
    var ss = props.settingsStorage

    return View({
      style: { padding: '12px', background: '#F2F3F5' }
    }, [
      Text({
        style: { fontSize: '20px', fontWeight: 'bold', marginBottom: '12px' },
        text: '环间便签设置'
      }),

      View({
        style: {
          background: '#FFFFFF',
          borderRadius: '14px',
          padding: '14px',
          marginBottom: '12px'
        }
      }, [
        Text({
          style: { fontSize: '15px', fontWeight: 'bold', marginBottom: '8px' },
          text: '关于'
        }),
        Text({
          style: { fontSize: '13px', color: '#666' },
          text: '环间便签 v2.0.0\n华米手表备忘录应用\n支持中文拼音输入\n基于 Zepp OS 4.0 开发'
        })
      ]),

      View({
        style: {
          background: '#FFFFFF',
          borderRadius: '14px',
          padding: '14px',
          marginBottom: '12px'
        }
      }, [
        Text({
          style: { fontSize: '15px', fontWeight: 'bold', marginBottom: '8px' },
          text: '数据导出'
        }),
        Text({
          style: { fontSize: '13px', color: '#666', marginBottom: '8px' },
          text: '导出手表上的所有便签数据'
        }),
        Button({
          label: '导出数据',
          style: {
            fontSize: '14px',
            borderRadius: '10px',
            background: '#2196f3',
            color: 'white'
          },
          onClick: function () {
            ss.setItem('rn_export_flag', '1')
          }
        }),
        Button({
          label: '备份数据',
          style: { fontSize: '14px', borderRadius: '10px', background: '#607D8B', color: 'white' },
          onClick: function () { ss.setItem('rn_backup_flag', '1') }
        })
      ]),

      View({
        style: {
          background: '#FFFFFF',
          borderRadius: '14px',
          padding: '14px',
          marginBottom: '12px'
        }
      }, [
        Text({
          style: { fontSize: '15px', fontWeight: 'bold', marginBottom: '8px' },
          text: '数据清空'
        }),
        Text({
          style: { fontSize: '13px', color: '#666', marginBottom: '8px' },
          text: '清空手表上的所有便签数据'
        }),
        Button({
          label: '清空数据',
          style: {
            fontSize: '14px',
            borderRadius: '10px',
            background: '#f44336',
            color: 'white'
          },
          onClick: function () {
            ss.setItem('rn_clear_flag', '1')
          }
        })
      ])
    ])
  }
})
