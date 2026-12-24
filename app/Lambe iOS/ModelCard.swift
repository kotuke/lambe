import SwiftUI

/// Модель на главном экране: название, подпись и оценки скорости и точности.
struct ModelCard<Action: View>: View {
    let name: String
    let note: String
    /// Оценки от 1 до 3 по замерам на iPhone 17 Pro Max.
    let speed: Int
    let accuracy: Int
    var isOn = false
    /// Недоступную модель показываем серой, но подпись с причиной остаётся разборчивой.
    var isAvailable = true
    @ViewBuilder var action: Action

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(name).font(.headline).foregroundStyle(isAvailable ? .primary : .secondary)
                    Text(note).font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer()
                if isOn { Image(systemName: "checkmark").fontWeight(.semibold).foregroundStyle(.tint) }
                action
            }
            // Крупному шрифту две шкалы в одной строке не помещаются.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 24) { levels }
                VStack(alignment: .leading, spacing: 6) { levels }
            }
        }
        .padding(.vertical, 4)
        .contentShape(.rect)
    }

    @ViewBuilder private var levels: some View {
        Level(name: "Скорость", value: speed, isAvailable: isAvailable)
        Level(name: "Точность", value: accuracy, isAvailable: isAvailable)
    }
}

extension ModelCard where Action == EmptyView {
    init(name: String, note: String, speed: Int, accuracy: Int, isOn: Bool = false, isAvailable: Bool = true) {
        self.init(name: name, note: note, speed: speed, accuracy: accuracy, isOn: isOn, isAvailable: isAvailable) { EmptyView() }
    }
}

private struct Level: View {
    let name: String
    let value: Int
    let isAvailable: Bool

    var body: some View {
        HStack(spacing: 8) {
            Text(name).font(.footnote).foregroundStyle(.secondary)
            HStack(spacing: 3) {
                ForEach(1...3, id: \.self) { step in
                    Capsule()
                        .fill(step > value ? AnyShapeStyle(.fill) : isAvailable ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                        .frame(width: 18, height: 6)
                }
            }
        }
        .fixedSize()
        .accessibilityElement()
        .accessibilityLabel("\(name) \(value) из 3")
    }
}
